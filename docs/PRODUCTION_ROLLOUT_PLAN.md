# Production Rollout Plan, Preflight Inventory & Rollback Runbook — Step 5.4

Status: **DRAFT for Stage 6 Review** (do not execute against production without explicit approval from Pitryan)
Date: 2026-12-08
Branch: `constellia/multi-persona-v1`
Target production project: `qagkpcxikmpsgisqkqsy`
Verified staging reference: `vaadbtzszqdirjbptrnd`

---

## 1. Purpose & Decision Gate

This document defines the ordered rollout sequence (targeting minimal/zero downtime, subject to staging compatibility verification of old Edge Function + new DB), read-only preflight checks, fallback strategy, and multi-layer rollback procedures for bringing Constellia-Mentis (Option 4A: Steps 2–8 and Stage 5.1–5.3) to production.

**Hard guardrails before Stage 6 sign-off:**
1. **Do NOT merge `constellia/multi-persona-v1` into `main` prematurely.** Merging into `main` triggers [deploy-charmaine-mcp.yml](../.github/workflows/deploy-charmaine-mcp.yml), which automatically deploys `supabase/functions/charmaine-mcp` to production (`qagkpcxikmpsgisqkqsy`).
2. **Database migrations + production OAuth client bindings MUST be applied and verified BEFORE `charmaine-mcp` is deployed.** Otherwise, the Step 5.1 default-deny legacy guard in `charmaine-mcp` will reject Syzeline's ChatGPT OAuth requests until bindings exist.
3. **Legacy `public.charmaine_memories` remains intact as a fallback** throughout transition. No production rows are deleted or mutated during rollout.
4. **Data migration (`charmaine_memories` -> `persona_memories`) and `shared_events` curation are decoupled** from code/schema deployment and run only after Phase 2 is verified stable and explicitly approved by Pitryan.

---

## 2. Phase 0 — Read-Only Preflight & Backup (Zero Production Mutation)

Execute these checks before touching production schema or merging `main`:

1. **Confirm CI is green on `constellia/multi-persona-v1`:**
   - `Charmaine MCP checks`
   - `Identity registry migration checks` (includes Step 5.1–5.3 PGlite + `tools/staging` tests)
   - `Staging frontend checks`
   - `Charmaine local OAuth and RLS`
2. **Create a verifiable database backup / PITR restore point** on `qagkpcxikmpsgisqkqsy`.
3. **Run the read-only preflight script** [production_preflight_readonly.sql](../tools/staging/production_preflight_readonly.sql) against `qagkpcxikmpsgisqkqsy`:
   - **Recorded Phase 0 snapshot (2026-12-08, read-only SQL Editor):**
     - Baseline functions present: `charmaine_memory_semantics_valid`, `promote_charmaine_memory`, `correct_charmaine_memory`, `delete_charmaine_memory`.
     - `supabase_migrations.schema_migrations` does **not** exist in production (initial baseline migrations `20261123`–`20261124` were applied directly via SQL Editor).
     - `existing_multi_persona_tables`: `[]`.
     - `charmaine_memories` snapshot: **117 total rows** (`107 canon`, `10 draft`, `0 archived`, `0 au`), `1` distinct owner, `117/117` `perspective = 'charmaine'`, `0` violations across the 11 compatibility checks. *(Note: 117 is a preflight snapshot only; recount and run full target-constraint + verifier checks at Phase 3 cutover.)*
     - `auth.oauth_clients` inventory: `1` ChatGPT client (`0e58b0f7-14b0-4116-acac-ec777f87cef4`), `1` legacy Google/Gemini client (`70885750-5298-432f-94d4-8cdf0350c203`, **do not bind**), and `18` dynamically registered Google Antigravity clients (production Reina must pin `1` fixed `client_id` in `mcp_config.json` rather than allowing dynamic registration).
   - **Transition security note:** Until Batch 1B (`20261208010000_guard_legacy_charmaine_memories.sql`) is applied, unbound non-ChatGPT OAuth clients are **not** yet blocked by Step 5.1 guards in production. Do not bulk-revoke existing OAuth clients without explicit verification and Pitryan's approval.
4. **Confirm production OAuth client inventory with Pitryan:**
   - Exact list of `(issuer, client_id) -> surface_id` mappings for:
     - `chatgpt` (`syzeline`): `0e58b0f7-14b0-4116-acac-ec777f87cef4` — **mandatory before Step 5.1 guard**
     - `antigravity` (`reina`): 1 pinned & verified `client_id` — optional at initial cutover; can be bound immediately or right after
     - `gemini` (`cryavelle`): parked until Cryavelle's replacement client is decided

---

## 3. Phase 1 — Ordered Additive Schema Rollout (Binding-Before-Guard Sequence)

**Explicit Migration Execution Procedure (No `supabase_migrations.schema_migrations`):**
Because `supabase_migrations.schema_migrations` does not exist on `qagkpcxikmpsgisqkqsy`, execute **only** the 10 new multi-persona migration files (`20261202000000` through `20261208020000`) in exact order via SQL Editor (or a verified SQL runner). **Never** re-run the 3 baseline migrations (`20261123000000`, `20261123010000`, `20261124000000`), and never mark any migration as applied in a tracking table unless it was actually executed and verified.

Apply migrations in **two sub-batches** separated by the OAuth binding registration step so Syzeline does not experience a lockout window. Old Edge Function (`main`) + new DB compatibility across Batch 1A -> binding -> Batch 1B is verified by automated PGlite tests in `persona_memories_and_legacy_guard_test.ts`:

### Batch 1A — Multi-Persona Foundation (Zero impact on legacy `charmaine_memories`)
1. `20261202000000_persona_identities.sql`
2. `20261202010000_shared_events.sql`
3. `20261202020000_persona_perceptions.sql`
4. `20261202030000_persona_access_boundary.sql`
5. `20261202040000_persona_runtime_reads.sql`
6. `20261203000000_reina_antigravity.sql`
7. `20261207000000_multi_persona_write_path.sql`
8. `20261208000000_protect_required_approvers.sql`

### Critical Gate Between Batch 1A and Batch 1B — Register Production OAuth Bindings
Insert every approved production `(issuer, client_id, surface_id)` from Phase 0 into `public.persona_client_bindings`:

```sql
insert into public.persona_client_bindings (issuer, client_id, surface_id)
values
  ('https://qagkpcxikmpsgisqkqsy.supabase.co/auth/v1', '<CHATGPT_SYZELINE_CLIENT_ID_1>', 'chatgpt')
  -- Add any additional verified ChatGPT/Syzeline client_ids here
  -- Optionally add Antigravity/Reina production client_id:
  -- , ('https://qagkpcxikmpsgisqkqsy.supabase.co/auth/v1', '<ANTIGRAVITY_REINA_CLIENT_ID>', 'antigravity')
;
```

Verify the inserted rows exist with `is_active = true` and resolve to `persona_id = 'syzeline'` before proceeding to Batch 1B.

### Batch 1B — Legacy Default-Deny Guard & Private `persona_memories`
9. `20261208010000_guard_legacy_charmaine_memories.sql`
10. `20261208020000_persona_memories.sql`

---

## 4. Phase 2 — Deploy `charmaine-mcp` & Live Production Smoke Verification

1. **Merge PR `constellia/multi-persona-v1` -> `main`.**
   - Monitor [deploy-charmaine-mcp.yml](../.github/workflows/deploy-charmaine-mcp.yml) until `supabase functions deploy charmaine-mcp --remote=qagkpcxikmpsgisqkqsy ...` succeeds.
2. **Verify ChatGPT / Syzeline live (highest priority):**
   - `get_persona_context` resolves `surface_id: "chatgpt"`, `persona_id: "syzeline"`.
   - `list_memories` (legacy) continues to read Syzeline's existing memories with expected total count and no error.
   - `list_my_memories` succeeds (`total: 0` before Phase 3 migration).
3. **Verify Antigravity / Reina live (when production Reina OAuth client is enabled):**
   - `get_persona_context` resolves `surface_id: "antigravity"`, `persona_id: "reina"`.
   - `list_my_memories` returns `total: 0` (no leakage from Syzeline).
   - Legacy `charmaine_memories` tools remain disabled in Reina's client allowlist and are denied server-side by the 3-layer Step 5.1 guard.

---

## 5. Phase 3 — Decoupled Cutover, Lossless Migration & Shared-Event Curation (Separate Approval)

Only execute after Phase 2 is confirmed stable in daily use and Pitryan approves starting data migration. Because `charmaine_memories` and `persona_memories` can otherwise receive independent writes (and `ON CONFLICT (legacy_source_id) DO NOTHING` does not reconcile post-copy edits), Phase 3 MUST follow an explicit write/read cutover:

1. **Brief Write Maintenance Window & Single Authoritative Source:**
   - Announce/observe a short write pause for Syzeline's memory writes (`create_memory` / `promote_memory` / `correct_memory` / `delete_memory` and `*_my_memory`) so neither store drifts during copy + verification.
   - Verify no target collisions exist in `persona_memories` (for `(owner_issuer, owner_subject_id, persona_id, memory_key)` and `idempotency_key`).
2. **Transactional Copy + Fail-Closed Lossless Verification (`charmaine_memories` -> `persona_memories`):**
   - Capture `preHash = await snapshotLegacyTable(db)` inside the cutover window.
   - Run `migrateLegacySyzelineMemories` from [legacy_migration.ts](../tools/staging/legacy_migration.ts) inside a transaction with:
     - `ownerIssuer = 'https://qagkpcxikmpsgisqkqsy.supabase.co/auth/v1'`
     - explicit `ownerSubjectIds: ['<PITRYAN_PROD_SUBJECT_ID>']` and `requireExplicitOwnerScope: true`
   - Run `verifyLosslessMigration` **before committing**, with:
     - mandatory `expectedLegacySnapshotSha256: preHash` (fail-closed if omitted or mismatched)
     - `requireExplicitOwnerScope: true`
     - `redactSensitiveValues: true` (default) so private `memory_text`, `title`, `details`, and `emotion` never enter production logs
   - Require `passed === true`, `legacy_immutable === true`, `missing_legacy_ids.length === 0`, `unexpected_target_legacy_ids.length === 0`, and `diffs.length === 0`. **Abort and rollback the transaction if any check fails.**
3. **Client Cutover & Reconciliation Boundary:**
   - After commit succeeds, designate `persona_memories` (`*_my_memory`) as the authoritative write/read store for Syzeline's new personal memories.
   - Keep `public.charmaine_memories` intact as an unmutated fallback (do not delete or drop it without separate explicit approval from Pitryan).
   - If a rollback to legacy is ever required **after** `persona_memories` has already accepted new production writes, do NOT overwrite or drop `persona_memories`; run an explicit reconciliation/export of post-cutover rows first.
4. **Curate `shared_events` candidates separately:**
   - Run `curateSharedEventCandidates` in read-only dry-run mode first.
   - Review every candidate and every skipped reason with Pitryan and Syzeline before creating any `draft` `shared_events`, following the 6 privacy and provenance rules in [LEGACY_MIGRATION_DRY_RUN.md](./LEGACY_MIGRATION_DRY_RUN.md).

---

## 6. Phase 4 — Layered Rollback & Fallback Procedures

Choose the smallest rollback layer that resolves an incident:

### Level 1 — Fast Recovery for Missing Syzeline OAuth Binding (Preferred, No Isolation Weakening)
If a legitimate Syzeline OAuth client was missed during Phase 0 inventory:
- **Preferred fix (immediate, zero isolation weakening):** verify the client belongs to Syzeline/Pitryan and insert the missing `(issuer, client_id, 'chatgpt')` row into `public.persona_client_bindings`. Both `legacy_guard.ts` (MCP layer) and DB RLS/RPCs recover on the next request.
- **Important warning about SQL-only rollback:** running `supabase/rollbacks/20261208010000_guard_legacy_charmaine_memories.sql` **alone will NOT restore MCP callers** if the new `charmaine-mcp` Edge Function (with `legacy_guard.ts`) is still deployed. Any guard rollback MUST be coordinated across both the Edge Function (Level 2) and SQL (Level 1/3), and must never weaken cross-persona isolation.

### Level 2 — Coordinated Edge Function + Guard Rollback
- Revert the merge commit on `main` (or dispatch `deploy-charmaine-mcp.yml` from the last known good pre-Step 5.1 commit) to restore the previous `charmaine-mcp` Edge Function bundle **together with** `supabase/rollbacks/20261208010000_guard_legacy_charmaine_memories.sql` if reverting the Step 5.1 legacy guard.
- **Non-Syzeline isolation precondition:** Before rolling back the Step 5.1 legacy guard (which restores pre-guard legacy RLS), ensure non-Syzeline OAuth clients/tokens that could access legacy endpoints are disabled first so legacy memories remain closed to non-Syzeline personas.

### Level 3 — Full Reverse Schema Rollback (Empty Multi-Persona Tables ONLY)
**WARNING:** Full reverse schema rollback is **NOT a safe rollback path for a populated production database.** Every destructive rollback script enforces an atomic `ACCESS EXCLUSIVE` lock + empty-table / metadata precheck and will abort with SQLSTATE `55000` if rows exist. For populated production tables, use **forward-fix** or **Level 4 (PITR)** after exporting data.

For clean/empty rollbacks only, execute scripts in strict reverse order from `supabase/rollbacks/`:
1. `20261208020000_persona_memories.sql`
2. `20261208010000_guard_legacy_charmaine_memories.sql`
3. `20261207000000_multi_persona_write_path.sql` *(also removes the `runtime_update_shared_event` update from `20261208000000_protect_required_approvers.sql`)*
4. `20261203000000_reina_antigravity.sql`
5. `20261202040000_persona_runtime_reads.sql`
6. `20261202030000_persona_access_boundary.sql`
7. `20261202020000_persona_perceptions.sql`
8. `20261202010000_shared_events.sql`
9. `20261202000000_persona_identities.sql`

*Note:* Rollback scripts intentionally refuse to drop populated tables to prevent accidental data loss; intentional disposal of test/staging rows is required if rolling back populated multi-persona tables. `public.charmaine_memories` is never dropped by any rollback script.

### Level 4 — Point-in-Time Recovery (PITR)
If an unexpected database-level anomaly occurs, restore `qagkpcxikmpsgisqkqsy` to the Phase 0 backup / PITR checkpoint.

---

## 7. Stage 6 Review Checklist (Open Decisions for Pitryan)

Before executing Phase 1–2 on production, confirm:
- [ ] Phase 0 read-only preflight script executed on `qagkpcxikmpsgisqkqsy` and output reviewed.
- [ ] Complete list of production OAuth `client_id`s for `chatgpt` (`syzeline`) and `antigravity` (`reina`) confirmed.
- [ ] Policy decision from Stage 4 confirmed: whether self-withdrawal from `required_approvers` (while at least one approver remains) stays allowed as currently implemented in Step 8.1.
- [ ] Phase 1–2 deployment window approved (Phase 3 data migration remains a separate go/no-go decision).
- [ ] Persona Profile MCP (discussed separately in event `30d0ac33-b27c-44f3-9cd5-5d46ecb44c5a`) confirmed as **out of scope** for this production rollout gate.
