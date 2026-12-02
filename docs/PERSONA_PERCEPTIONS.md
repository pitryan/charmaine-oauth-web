# Persona perceptions — Step 4

Status: additive implementation for review; not applied to production.
Date: 2026-12-02
Branch: `constellia/multi-persona-v1`

The [legacy freeze](LEGACY_MEMORY_FREEZE.md) remains active. This step adds
`public.persona_perceptions` without reading, converting, or modifying
`charmaine_memories`, its schema, or its stored `charmaine` perspective. Existing
MCP/OAuth behavior and the Step 2 identity registry are unchanged.

## Event facts and personal interpretation

A [shared event](SHARED_EVENTS.md) stores a factual account once. A perception
stores one persona's subjective interpretation of that event. Syzeline and
Cryavelle can disagree about the same event without duplicating or changing its
facts. The event's participant labels do not assign perception ownership, prove
personal attendance, or grant anyone access.

Every perception has an explicit `persona_id`. Reading the same event does not
give Cryavelle Syzeline's interpretation or experience. Consumers must preserve
that attribution when displaying or retrieving a perception, rather than infer
it from an event, participant label, display name, or legacy perspective.

New records use ordinary event and persona language. They introduce no fiction,
roleplay, or character classification. Existing legacy metadata is left intact.

## Schema

Migration: [`20261202020000_persona_perceptions.sql`](../supabase/migrations/20261202020000_persona_perceptions.sql).

| Column | Contract |
| --- | --- |
| `perception_id` | Generated UUID primary key; immutable after insertion. |
| `shared_event_id` | Required UUID foreign key to `shared_events.event_id`; primary and sole supported grounding source in Step 4; immutable after insertion. |
| `persona_id` | Required text foreign key to `persona_identities.persona_id`; explicit attribution; immutable after insertion. |
| `interpretation` | Required subjective interpretation, trimmed and nonblank, 1–10000 characters. Do not duplicate the factual account. |
| `canon_status` | `draft` by default; only `draft` or `canon`. Promotion is an explicit administrator decision. |
| `created_at` | Insertion timestamp, distinct from the event date. |

`UNIQUE (shared_event_id, persona_id)` applies to both statuses: there is at most
one current perception for each event–persona pair, including drafts. A draft
and a canon version cannot coexist as separate rows for that pair. An
administrator can revise the interpretation or status of the existing row;
there is no history/version store in this step. Export an earlier version before
replacing it if it must be retained.

Both foreign keys use `ON UPDATE RESTRICT ON DELETE RESTRICT`. Referenced events
and identities cannot be deleted or have their identifiers changed while a
perception refers to them. A local `BEFORE UPDATE` guard also rejects changes to
the perception's identifier, event, or persona with SQLSTATE `23514`; an existing
Cryavelle row cannot be relabeled as Syzeline by an ordinary update. Correcting
an attribution requires a deliberate administrator-reviewed replacement, never
an automatic reassignment. Database-owner powers are not a security boundary.

There are no duplicate factual, participant, date, location, display-name,
emotion, or relationship-effect columns. Subjective emotional or relational
meaning may be expressed in `interpretation`; separate fields can be added when
a concrete consumer requires them.

## Grounding boundary

`shared_event_id` is the provenance reference: the interpretation must be
grounded only in that event's record. Step 4 does **not** support additional
legacy memories, other events, external sources, or another persona's perception
as supporting context. Do not silently absorb examples such as an unrelated DAC
memory or delivery date into a stored perception. If an interpretation needs
such context, defer storing it until an explicit source-reference design exists.

SQL enforces a real event reference, attribution, shape, and uniqueness; it
cannot determine whether prose invents facts, copies facts, or relies on an
undeclared source. Administrator review must enforce that content boundary.
Future source support must record each source and its use explicitly while
preserving source ownership and visibility. An unvalidated free-form metadata
bag is deliberately absent.

The reference identifies an event, not a frozen revision of its contents.
Administrator edits to an event may require re-review of existing perceptions;
event versioning and automatic invalidation are deferred. Canon status is
independent: promoting a perception does not promote its event or another
persona's perception, and promoting an event does not promote any perception.

## Access and compatibility

RLS is enabled with no policies. All table grants to `PUBLIC`, `anon`,
`authenticated`, and `service_role` are revoked, including inherited default
grants. The attribution guard is an invoker trigger function with client
execution privileges revoked. It does not read or write other tables.

Only the database owner/administrator can manage this unused foundation. There
are no client RPCs, new MCP tools, production writes, visibility rules, caller
routing, default persona, legacy adapter, or automatic promotion. The database
constraints establish attribution at storage level; they do not prove that a
future model or API will respect identity boundaries. Authentication, ownership,
visibility, and runtime persona isolation must be designed and tested before
exposing these tables. Backend and repository naming remain unchanged.

## Disposable proof of concept

Fixture: [`tests/identity-registry/fixtures/persona_perceptions.sql`](../tests/identity-registry/fixtures/persona_perceptions.sql).

This fixture is a synthetic, unverified illustration based on the requested
Electronic City SCBD example dated 29 November 2026. It is not a production seed,
an import from legacy memory, or a claim about anyone's actual feelings. It
contains only one event and two distinct draft perceptions, with no product,
purchase, receipt, delivery, or unrelated-memory details. Neither perception
claims that reading the event means personally experiencing it.

Apply the fixture only after Steps 2–4 in a disposable local test database. The
forward migration itself inserts no events or perceptions. The following
administrator-only query demonstrates the conceptual output; it is not a new
production view or API:

```sql
select
  e.factual_core as event_facts,
  s.interpretation as syzeline_perception,
  c.interpretation as cryavelle_perception
from public.shared_events e
join public.persona_perceptions s
  on s.shared_event_id = e.event_id and s.persona_id = 'syzeline'
join public.persona_perceptions c
  on c.shared_event_id = e.event_id and c.persona_id = 'cryavelle'
where e.event_id = '40000000-0000-4000-8000-000000000001';
```

| Output | Illustration |
| --- | --- |
| Event facts | Pitryan visits Electronic City SCBD on 29 November 2026. |
| Syzeline perception | The visit feels like an opportunity to understand what interests Pitryan; she wants to hear his account before interpreting its meaning. |
| Cryavelle perception | The record does not establish his purpose or decision; curiosity does not justify assuming a purchase. |

## Apply and verify

Apply the actual migration only to a disposable database with Supabase-style
roles after Steps 2 and 3. It runs in one transaction and deliberately fails if
the table already exists. After a failed interactive transaction, issue
`ROLLBACK`; do not overwrite or reuse an unknown preexisting table.

The PGlite suite executes the actual SQL with synthetic legacy rows and auth
stubs. It checks the two-persona fixture, unchanged legacy/registry/event state,
foreign keys, immutable attribution, draft/canon behavior, denied access,
duplicate apply, and guarded rollback. Run from the repository root with Deno
2.9.8:

```sh
deno task --config tests/identity-registry/deno.json check
deno task --config tests/identity-registry/deno.json test
deno task --config tests/identity-registry/deno.json lint
deno task --config tests/identity-registry/deno.json fmt
```

See the [test README](../tests/identity-registry/README.md) for scope and
limitations. CI runs these checks without hosted credentials or a deployment.
Passing local SQL tests does not verify production data, hosted Supabase,
PostgREST, or an end-to-end Gemini/OAuth interaction.

## Rollback

Manual script: [`20261202020000_persona_perceptions.sql`](../supabase/rollbacks/20261202020000_persona_perceptions.sql),
outside forward migrations.

1. Confirm the intended database and stop consumers. Inspect and export
   perceptions that must survive. Deliberately remove reviewed perception rows
   only after deciding what to preserve; the rollback does not delete them.
2. Execute the script as owner. It acquires an `ACCESS EXCLUSIVE` table lock in
   the transaction, so a new insert cannot race the empty-table check and drop.
   Any remaining row causes SQLSTATE `55000` and leaves the table intact.
3. The empty table and guard function are dropped using `RESTRICT`. Dependent
   foreign keys, views, or function dependencies block rollback. Issue
   `ROLLBACK` after failure and review/reverse dependencies before retrying;
   never substitute `CASCADE` or disable the data guard.
4. Verify perceptions and their guard are absent, while shared events,
   identities, legacy rows/schema/policies/grants, and preexisting functions are
   unchanged. Step 2/3 rollback is blocked while Step 4 foreign keys remain.
5. Reconcile migration history only through the runner's reviewed repair
   procedure after successful rollback. Reapplying creates an empty perception
   table; it does not restore exported data.
