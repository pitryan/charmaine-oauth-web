# Shared events — Step 3

Status: local additive implementation; not applied to production.

The legacy freeze remains active. This step introduces `public.shared_events`
without reading, copying, modifying, or reinterpreting `charmaine_memories`.
The identity registry and existing MCP/OAuth behavior remain unchanged.

## Contract

- `event_id`: generated UUID primary key; stable reference for persona perceptions.
- `factual_core`: required trimmed factual account, 1–10000 characters. Keep
  personal interpretation, emotion, and first-person persona memories out of it.
  SQL validates shape, not factual truth; an administrator reviews content.
- `occurred_on`: optional finite calendar date. NULL means unknown or less precise;
  explain known approximate timing in factual_core without inventing a date/time.
- `location`: optional trimmed nonblank label, at most 500 characters.
- `participants`: descriptive labels, including humans, stored as a one-dimensional
  text array with at most 100 entries; defaults to empty (unspecified).
  These labels are not authentication keys or links to persona identities.
- `canon_status`: draft by default, or canon after administrator review.
- `created_at`: insertion timestamp, distinct from the event date.

There are no seeded events or imports. A shared fact is stored once and can be
referenced by multiple [persona perceptions](PERSONA_PERCEPTIONS.md); semantic
deduplication is a review task, not a uniqueness constraint on prose.
Participation does not mean awareness. Step 4 lets Syzeline and Cryavelle hold
different interpretations of one event without duplicating its factual account.

## Access and scope

Only the database owner/administrator manages this foundation. RLS has no policies
and all grants to PUBLIC, anon, authenticated, and service_role are revoked.
There are no client tools, default persona, visibility grants, owner inference,
or links to legacy records. Step 4 adds administrator-only persona perceptions.
Caller routing, visibility, and reviewed canon promotion through an API remain
later steps. Do not expose this table until ownership and visibility have been
designed and tested together.

## Apply and verify

Run `supabase/migrations/20261202010000_shared_events.sql` only against a
disposable local database with Supabase roles for this step. The transaction
fails if the table already exists; issue ROLLBACK after a failed interactive
apply. Do not silently reuse or overwrite a preexisting table.

The shared-events test in `tests/identity-registry/` runs the actual SQL in
PGlite with synthetic legacy rows and auth stubs. Use the existing Deno 2.9.8
check/test/lint/fmt commands in that directory. CI runs the Step 2–4 suites. This is
not verification of production data, OAuth HTTP, or hosted Supabase deployment.

## Rollback

1. Confirm the intended database and stop any consumers. Export events that must
   survive rollback; dropping the table permanently removes all its events.
2. As owner, execute `supabase/rollbacks/20261202010000_shared_events.sql`.
   It is outside forward migrations and uses a transaction and RESTRICT.
3. If a perception FK/view depends on this table, rollback fails. Step 4 now
   introduces this dependency even when its perception table is empty. Issue
   ROLLBACK, review/reverse the dependent step first; never substitute CASCADE.
4. Verify shared_events is absent while registry and legacy rows/schema/policies/
   grants/functions are unchanged. No legacy restoration is required.
5. Reconcile recorded migration history through the runner's reviewed repair
   procedure only after successful rollback, before reapplying. Reapply creates
   an empty table and does not restore exported events automatically.
