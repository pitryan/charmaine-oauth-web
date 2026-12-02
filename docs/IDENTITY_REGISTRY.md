# Identity registry — Step 2

Status: additive implementation for review; not applied to production.
Date: 2026-12-02
Branch: `constellia/multi-persona-v1`

The [legacy memory freeze](LEGACY_MEMORY_FREEZE.md) remains active. This step
adds identity metadata separately from `charmaine_memories`; it neither converts
legacy memories nor changes their meaning, perspective, ownership, or access.

## Schema and identity boundary

Migration: [`20261202000000_persona_identities.sql`](../supabase/migrations/20261202000000_persona_identities.sql).

`public.persona_identities` is a small, administrator-managed catalog:

| Column | Contract |
| --- | --- |
| `persona_id` | Text primary key, 1–64 characters, starts with a lowercase ASCII letter, followed by lowercase ASCII letters, digits, or underscores. A stable identity identifier. |
| `display_name` | Required human-readable label, 1–120 characters, trimmed of surrounding spaces and not whitespace-only. Not an authorization key. |

The migration seeds exactly:

| persona_id | display_name |
| --- | --- |
| `syzeline` | Syzeline |
| `cryavelle` | Cryavelle |

Identifiers are independent of platform: Cryavelle remains `cryavelle` whether
accessed through Gemini, Antigravity, or another future surface. Adding another
persona requires an administrator-reviewed insert, not an enum/schema change.
Treat existing identifiers as stable; future consumers should reference them
with foreign keys. Display labels may evolve without changing identity.

This catalog contains no memory, owner, platform, OAuth client, alias, or
visibility assignment. Having a row does **not** give a persona access to any
memory. There is no default persona, automatic platform detection, or
`charmaine` alias resolution. The conceptual association between legacy
Charmaine and Syzeline remains documented in the freeze, not implemented here.

## Access and MCP compatibility

RLS is enabled with no policies. All table grants are explicitly revoked from
`PUBLIC`, `anon`, `authenticated`, and `service_role`, including privileges
inherited from Supabase default grants. Only the migration owner/administrator
can manage this unused foundation. There is no client-facing RPC or MCP tool.
Later steps must review grants, caller identity, and visibility together before
exposing the catalog or using it for authorization.

Inspection of the current implementation established these boundaries:

- [Memory Contract v2](../supabase/functions/charmaine-mcp/MEMORY_CONTRACT.md)
  continues to describe Syzeline autobiographical memories with the stored
  `perspective` value `charmaine`.
- `create_memory` still fixes that perspective to `charmaine`; `search_memories`
  and `list_memories` continue querying only `charmaine_memories`.
- All seven existing MCP tools, their arguments/results, OAuth middleware, and
  request-scoped user client stay unchanged. The registry is not consulted.
- Earlier migrations establish legacy write policies and correction/deletion/
  promotion RPCs. Step 2 does not edit or rerun those migrations, change their
  grants/policies, or add any legacy columns, triggers, or foreign keys.

Shared events, persona perceptions, visibility, caller routing, and the legacy
compatibility adapter remain later steps. The historical count of 106 accessible
canon memories is not a schema invariant or a test fixture requirement.

## Apply and verify

The forward migration is a single transaction. It creates the catalog and its
constraints, closes client access, and inserts the two identities atomically.
It deliberately fails if the table already exists: do not overwrite, silently
reuse, or reseed an unknown registry. Normal migration history prevents duplicate
application. An error aborts the transaction; issue `ROLLBACK` before reusing a
failed interactive database session.

For this step, apply only to a fresh disposable local database with the Supabase
roles. No hosted project link, production credentials, `db push`, or deployment
is needed. A later production application is a separate reviewed operation.

The dedicated tests execute the actual migration and rollback in ephemeral
PostgreSQL via PGlite, with synthetic roles and legacy fixtures. They cover
seed identities, extensibility, constraints, access denial, legacy preservation,
duplicate-application failure, rollback, and dependency protection. See
[`tests/identity-registry/README.md`](../tests/identity-registry/README.md) for
commands and limitations. These tests do not inspect production or establish
that its current schema matches the synthetic baseline.

## Rollback

Manual script: [`supabase/rollbacks/20261202000000_persona_identities.sql`](../supabase/rollbacks/20261202000000_persona_identities.sql).
It is intentionally outside `supabase/migrations/` so a forward migration runner
cannot execute it accidentally.

1. Confirm the target is the intended disposable/reviewed database and that no
   application consumer relies on the registry. Review/export any identity
   metadata added since Step 2 if it must be retained.
2. Execute the rollback script as the table owner/administrator. It uses a
   transaction and `DROP TABLE public.persona_identities RESTRICT`.
3. If a later view, foreign key, or other database dependency exists, rollback
   fails. Roll back the failed transaction and review/reverse the dependent step
   first. Never replace `RESTRICT` with `CASCADE`.
4. Verify that the registry is absent and legacy memory rows, schema, policies,
   grants, and RPCs are unchanged. No legacy restoration is necessary because
   the forward and rollback scripts never operate on legacy objects.
5. If a migration runner recorded the forward migration, reconcile its history
   through that runner's reviewed rollback/repair procedure before reapplying.
   This SQL script does not alter migration bookkeeping. Do not remove history
   while the table is still present.

Rollback deletes the registry and all its metadata, including any later-added
identities; it cannot reconstruct them. Reapplying after a successful rollback
recreates only the two original seeds. Step 2 has no runtime consumers, so
removing it requires no MCP deployment or changes to legacy perspective rows.
