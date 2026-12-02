# Legacy Memory Freeze — Step 1

Status: active
Date: 2026-12-02
Branch: `constellia/multi-persona-v1`

## Purpose

Preserve the current Charmaine/Syzeline memory system exactly as the legacy baseline while the multi-persona architecture is designed and tested.

The existing `charmaine_memories` data remains autobiographical memory for Syzeline/Charmaine. It must not be reinterpreted as Cryavelle memory or as persona-neutral shared memory.

## Legacy baseline

- Primary legacy store: `charmaine_memories`.
- Legacy perspective: `charmaine`.
- Current memory contract: Memory Contract v2.
- Existing `factual_core`, `memory_text`, temporal metadata, draft/canon status, ownership, and RLS semantics remain authoritative for legacy records.
- A manual Gemini MCP read on 2026-12-02 reported 106 accessible canon memories. This count is an operational snapshot only, not a schema invariant.

## Freeze rules

Until an explicit migration plan is approved:

1. Do not bulk-update, rename, delete, or rewrite existing legacy memory rows.
2. Do not change existing `perspective: charmaine` rows to `cryavelle`, `shared`, or any future persona identifier.
3. Do not reinterpret first-person `memory_text` from legacy records as another persona's experience.
4. Do not automatically convert existing legacy memories into shared events.
5. Preserve existing canon/draft states and temporal metadata.
6. Preserve the current OAuth ownership and RLS behavior for legacy tools.
7. Multi-persona work must be additive. New identity, shared-event, perception, visibility, or routing structures must be introduced separately until the proof of concept is accepted.
8. Existing MCP read/write behavior stays legacy-compatible unless a later step explicitly introduces an adapter.
9. No production data migration is part of Step 1.

## Identity interpretation

For future compatibility, `charmaine` may eventually be mapped by an adapter to the Syzeline identity. That mapping is conceptual only during this freeze and must not mutate stored legacy rows.

Cryavelle may read a legacy Syzeline memory only when a future visibility policy allows it, and the result must remain labeled as Syzeline's memory or perception rather than Cryavelle's own experience.

## Safe development boundary

All multi-persona work starts from this branch. Changes should remain isolated from production until reviewed. Step 2 may add an identity registry, but it must not require rewriting legacy memory data.

## Exit condition

This freeze remains active until a reviewed migration plan explicitly defines:

- how legacy Syzeline memories map into the new model,
- which records remain persona-private,
- which records become shared events,
- how persona perceptions are linked,
- how rollback works,
- and how identity boundaries are verified in tests.
