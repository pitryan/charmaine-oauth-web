# Legacy Migration Dry-Run & Lossless Verifier — Step 5.3

Status: verified on local PGlite synthetic fixture (no production data touched, no legacy mutation)
Date: 2026-12-08
Branch: `constellia/multi-persona-v1`

## Scope & Safety Boundaries

Step 5.3 implements and verifies the **Stage 5B** migration and curation primitives in [legacy_migration.ts](../tools/staging/legacy_migration.ts) with full PGlite end-to-end and negative tests in [legacy_migration_dry_run_test.ts](../tests/identity-registry/legacy_migration_dry_run_test.ts):

1. **Zero mutation to legacy storage**: `public.charmaine_memories` is never `UPDATE`d or `DELETE`d. Both `migrateLegacySyzelineMemories` and `verifyLosslessMigration` verify table immutability via canonical SHA-256 snapshots of the entire legacy table before and after execution.
2. **No production execution**: all verification runs against synthetic fixtures in PGlite (and later an explicitly approved staging copy). Production rollout remains gated on Step 5.4 and Stage 6 review.
3. **Private-by-default ownership**: every eligible legacy row (`perspective = 'charmaine'`) maps 1:1 into `public.persona_memories` with `persona_id = 'syzeline'`, exact `(owner_issuer, owner_subject_id = owner_id)`, `legacy_source_id = id`, and `shared_event_id = null`. Rows with any other `perspective` are skipped and logged with an explicit reason.

## 1:1 Lossless Verification Standard

`verifyLosslessMigration` only returns `passed: true` when all of the following hold simultaneously:

- **Cardinality**: eligible source count equals migrated target count (`missing_legacy_ids = []`, `unexpected_target_legacy_ids = []`).
- **Identity & ownership**: `legacy_source_id = id`, `memory_key`, `owner_issuer`, `owner_subject_id = owner_id`, and `persona_id = 'syzeline'`.
- **Narrative & editorial fields**: exact match on `title`, `memory_text`, `canon_status` (`draft`/`canon`/`archived`/`au`), `category`, `importance`, `clarity`, `origin`, `emotion`, `people`, and `tags`.
- **Temporal & Memory Contract v2 semantics**: exact match on `period`, `school_year`, `event_year`, `created_at` (epoch timestamp), and canonical JSON deep-equality on `details` (preserving `factual_core`, `continuity_mode`, `temporal_precision`, `occurred_at`, `occurred_on`, `temporal_note`, `uncertain_fields`, `memory_type`, and any pre-v2 legacy keys).
- **Legacy immutability**: SHA-256 snapshot of `public.charmaine_memories` matches the pre-migration snapshot.

Negative tests confirm that mutating any target field (`canon_status`, `details.uncertain_fields`), deleting a migrated row, or mutating a legacy row causes `verifyLosslessMigration` to fail with exact field/ID diagnostics.

## Shared-Event Candidate Curation (6 Privacy & Provenance Rules)

`curateSharedEventCandidates` produces **draft-only proposals** without mutating any table:

1. **Default private**: only `perspective = 'charmaine'`, non-`archived`/`au`, `memory_type = 'event'` rows are evaluated; everything else is skipped with an explicit reason.
2. **Real shared experiences only**: requires `continuity_mode = 'shared_experience'` and a non-empty structured `factual_core`. `original_fiction`, `told_by_pit`, `reconstructed_companion`, and pre-v2 rows stay private.
3. **`people` is a hint, not proof or consent**: participant hints are recorded in `people_hints` for human review and never auto-grant read access or `required_approvers` to other personas.
4. **Strict separation of fact vs personal POV**: only `details.factual_core` is projected to the candidate `shared_event.factual_core`. `memory_text`, `emotion`, and subjective interpretation remain in Syzeline's private memory / separate POV proposal with `share_by_default: false`.
5. **Provenance, temporal metadata, and deduplication**: every candidate records `source_legacy_ids`, `source_memory_keys`, `source_canon_statuses`, full temporal anchor + `uncertain_fields`, and deduplicates matching `(temporal_anchor, normalized factual_core)` records.
6. **Draft-only output**: `proposed_canon_status` is always `'draft'`, `proposed_grant_personas` defaults to `['syzeline']`, and promotion/sharing requires separate explicit review.

## Verification Commands

Run from `charmaine-oauth-web/tests/identity-registry`:

```powershell
deno task check
deno task lint
deno task fmt
deno task --config ../../tools/staging/deno.json check
deno task --config ../../tools/staging/deno.json lint
deno task --config ../../tools/staging/deno.json fmt
deno task --config ../../tools/staging/deno.json test
deno task test
```
