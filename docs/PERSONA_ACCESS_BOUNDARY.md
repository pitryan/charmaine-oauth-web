# Caller identity and visibility — Step 5

Status: additive administrator-only foundation, not applied to production.
Branch: `constellia/multi-persona-v1`.

The [legacy freeze](LEGACY_MEMORY_FREEZE.md) remains active. This step adds an
access contract around [shared events](SHARED_EVENTS.md) and
[persona perceptions](PERSONA_PERCEPTIONS.md). It does not modify legacy memory,
the Step 2–4 rows, their columns, grants, policies, or existing functions. New
incoming FKs necessarily add internal integrity triggers and restrict deletion
of referenced parents. No runtime handler, OAuth flow, or backend name changes.

## Identity and trust boundary

Persona and surface are different identifiers:

| Surface | Persona |
| --- | --- |
| `chatgpt` | `syzeline` |
| `antigravity` | `syzeline` |
| `gemini` | `cryavelle` |

The existing `cryavelle` identifier represents Cryavelle Novaire. No duplicate
persona is created for a platform or display name. Multiple approved OAuth
clients may map to one surface, and multiple surfaces may map to one persona.

Resolution follows this exact chain:

1. A future trusted gateway validates the access token: signature, trusted
   issuer, audience, expiry, and authenticated subject. It establishes the
   request's `auth.jwt()` and `auth.uid()` context. Never merely decode a JWT.
2. `resolve_persona_caller()` uses the verified top-level `iss` and `client_id`
   to find an administrator-approved client binding. Matching is exact and
   case-sensitive; unknown or missing values do not fall back to a persona.
3. The binding identifies a surface; the surface catalog identifies a persona.
   The JWT role must be `authenticated`, and a non-null UUID subject must agree
   with `auth.uid()`. The result retains subject, issuer, client, surface, persona.

The resolver accepts **no caller identity arguments**. Prompt contents, tool
arguments, headers, platform labels, `user_metadata`, and JWT fields named
`persona_id` or `surface_id` cannot select the persona. Client display names and
self-registration are not trusted. Sharing one OAuth client ID between surfaces
that require different personas is ambiguous and unsupported; use separately
approved registrations. The `(issuer, client_id)` primary key prevents two
simultaneous mappings. Administrator changes to mappings are deliberate security
configuration changes and require review.

No real client IDs are guessed or seeded. Only the three surface mappings are
seeded. An administrator must verify actual registrations before adding client
bindings in a later reviewed deployment.

**These SQL helpers do not validate JWT signatures and are not exposed to API
roles.** Direct database administrators can set simulated claims and bypass
access controls. Tests use this capability only in a disposable database.
Runtime authentication and authorization integration remains a separate gate.

## Additive schema

Migration: [`20261202030000_persona_access_boundary.sql`](../supabase/migrations/20261202030000_persona_access_boundary.sql).

| Table | Key and purpose |
| --- | --- |
| `persona_surfaces` | `surface_id` PK; FK `persona_id`. Three deterministic mappings. |
| `persona_client_bindings` | `(issuer, client_id)` PK; FK `surface_id`. Approved client routing. Starts empty. |
| `shared_event_access` | `shared_event_id` PK/FK; `owner_issuer`, `owner_subject_id`. Immutable event/account association; starts empty. |
| `shared_event_persona_grants` | `(shared_event_id, persona_id)` PK/FKs. Explicit allowed event audience; starts empty. |
| `persona_perception_grants` | `(perception_id, grantee_persona_id)` PK/FKs. Explicit additional perception readers; starts empty. |

All FKs use `ON UPDATE RESTRICT ON DELETE RESTRICT`. Surface IDs are bounded
lowercase identifiers; issuer/client strings are bounded, nonblank, and contain
no whitespace. No URL normalization or case folding occurs. Event/account
binding updates are rejected by `guard_shared_event_access_identity()`: changing
an event's account requires a deliberate reviewed replacement, not an update.
Account identity is the pair `(issuer, subject)`, not subject alone. A matching
persona on another account or issuer never grants access. This assumes the
surfaces use the same authenticated account for the same event; linking distinct
accounts is not inferred or implemented. Account references deliberately do not
add an FK or trigger to the existing auth/legacy tables.

Perception ownership remains `persona_perceptions.persona_id`. There is no
visibility column added to Step 4 and no copy of its interpretation or facts.
A redundant grant to the existing owner is harmless: owner access still reports
`owner`; such a grant is unnecessary. No grant timestamps/history or sharing API
are introduced; access changes are explicit administrator operations.

## Visibility and read contract

`read_visible_shared_event(event_id)` returns a row only when:

- the caller resolves through an approved binding;
- the event has an account scope matching the verified issuer **and** subject;
- the caller persona has an explicit event grant.

No scope or no grant means deny. One allowed persona provides a private event
audience; multiple allowed personas share the same event record. The table name
`shared_events`, participant labels, or owning a perception never grants access.

`read_visible_persona_perception(perception_id)` additionally requires either:

- `persona_perceptions.persona_id` equals the reader persona; or
- a matching explicit perception grant exists.

Thus perceptions are private to their owner persona by default, within an
accessible event/account. Event sharing does not share perceptions. Perception
sharing does not share its event: both permissions are required. Removing an
event grant hides its facts and all related perceptions from that reader,
including their own perception. Removing a perception grant hides the shared
perception. Removing a client binding prevents further resolution. All decisions
are made from current records, with normal transaction-snapshot semantics; there
is no cached authorization decision in these helpers.

Unauthorized and missing IDs both return zero rows to a trusted helper consumer.
Malformed argument types fail validation without returning content. There is no
list/search/count endpoint. Draft/canon status is preserved, not used as an
implicit visibility grant or promotion mechanism. Sharing a draft is deliberate.

Event output contains the existing event fields plus `reader_persona_id`.
Perception output always includes:

- `perception_id`, `shared_event_id`;
- `owner_persona_id`, `reader_persona_id`;
- `access_basis`: `owner` or `explicit_grant`;
- `grounding_source`: `shared_event`;
- unchanged `interpretation`, `canon_status`, and `created_at`.

Consumers must keep owner and reader separate. A Cryavelle read of a shared
Syzeline perception remains **Syzeline's perception**, never Cryavelle's memory
or firsthand experience. Reading the event proves neither participation nor
personal experience. Provenance remains event-only as defined by Step 4; extra
memory contexts, event revisions, and semantic validation of prose are deferred.

## Access and deployment boundary

Every new table has RLS enabled without policies. All table privileges and
helper EXECUTE privileges are revoked from PUBLIC, anon, authenticated, and
service_role, including broad default grants. Helpers use invoker rights and
`search_path=pg_catalog`; all referenced tables/functions are schema-qualified.
Existing Step 2–4 grants remain unchanged. No SECURITY DEFINER escape or public
MCP read/write path is introduced.

Consequently, API roles cannot call even the read helpers in this step. A future
runtime adapter needs a separately reviewed privilege/RLS design and verified
request context. Do not enable this by broadly granting table access: the helper
contract is not an RLS policy on the underlying tables. Do not use a database
owner connection to expose caller-supplied claims or arbitrary SQL.

Legacy `charmaine` can conceptually refer to Syzeline, but no executable legacy
alias, importer, visibility grant, read adapter, or row rewrite is added. Existing
legacy MCP behavior is outside this new boundary and remains frozen. Step 5 does
not retroactively enforce persona isolation on the legacy endpoint.

## Disposable Electronic City proof of concept

The tests first load the synthetic Step 4 Electronic City SCBD fixture dated
29 November 2026, then [`persona_access_boundary.sql`](../tests/identity-registry/fixtures/persona_access_boundary.sql).
The latter contains synthetic clients, one account scope, two event grants, and
no perception grants. No historical truth, actual feelings, or production client
registration is asserted.

| Caller/stage | Event | Syzeline perception | Cryavelle perception |
| --- | --- | --- | --- |
| ChatGPT or Antigravity, initial | Visible | Owner | Denied |
| Gemini, initial | Visible | Denied | Owner |
| Gemini, after explicit Syzeline-to-Cryavelle grant | Visible | Explicit grant; owner remains `syzeline`, reader `cryavelle` | Owner |
| Gemini, after that grant is revoked | Visible | Denied | Owner |
| Gemini, after event grant is revoked | Denied | Denied | Denied |

The test performs the explicit share by inserting only
`(Syzeline perception ID, 'cryavelle')` into `persona_perception_grants`. It
compares the returned interpretation and source event with the original and
verifies that source records remain unchanged throughout.

## Validation and rollback

Run the existing `check`, `test`, `lint`, and `fmt` tasks with
`--config tests/identity-registry/deno.json` using Deno 2.9.8. The Step 5 test
executes the actual migration and rollback with PGlite, synthetic Supabase roles,
and auth stubs. It covers mappings, spoof inputs, private/share/revoke decisions,
account/issuer isolation, constraints, role denials, safe replay/rollback, and
unchanged snapshots of legacy and Step 2–4. The existing CI workflow discovers
this suite through the updated task and also runs the 67 legacy MCP tests.
No hosted project, credentials, deployment, or migration push is involved.

Manual rollback: [`20261202030000_persona_access_boundary.sql`](../supabase/rollbacks/20261202030000_persona_access_boundary.sql), outside forward migrations.

1. Stop consumers and review/export access data. Deliberately remove reviewed
   perception grants, event grants, account scopes, and client bindings in that
   dependency order. The rollback never deletes these rows on your behalf.
2. Review/export any changed surface catalog and deliberately restore the exact
   original three seeds. An added, deleted, or reassigned surface blocks rollback.
3. Run the script as administrator only against the intended database. Exclusive
   locks keep guard checks and drops atomic with respect to writes. Remaining
   configuration/grants or changed seeds raise `55000`.
4. All drops use `RESTRICT`; catalog-tracked FK, view, and function dependencies
   block removal. Any failure rolls back prior drops. End a failed interactive
   transaction with `ROLLBACK`; never substitute CASCADE. As with PostgreSQL
   generally, external code and dynamic SQL references require manual review.
5. Verify Step 5 objects are absent and all earlier stores remain intact.
   Reconcile migration-runner history only after success. Reapply restores the
   three mappings and otherwise empty access tables, not exported grants.

Production application, real-client enrollment, token/gateway integration,
multi-user sharing, model behavior, OAuth HTTP/PostgREST testing, sharing UI,
audit history, and additional-source provenance remain deferred. Successful
local tests establish the storage/helper contract, not end-to-end deployment
readiness or an audit of existing production data.
