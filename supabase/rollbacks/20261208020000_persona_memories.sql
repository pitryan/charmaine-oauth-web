-- Rollback Step 5.2: drop per-persona private autobiographical memory RPCs
-- and table. Zero legacy charmaine_memories or shared_events rows are touched.

begin;

drop function if exists public.runtime_delete_my_memory(text, text, text);
drop function if exists public.runtime_correct_my_memory(text, text, text, jsonb);
drop function if exists public.runtime_promote_my_memory(text, text, text, text);
drop function if exists public.runtime_create_my_memory(
  text, text, text, text, text, integer, text, text[], text[], text, text, text, integer, uuid, jsonb
);
drop function if exists public.runtime_list_my_memories(
  text, text, integer, text, text, text, uuid, integer, integer
);
drop function if exists public.runtime_search_my_memories(text, text, text, uuid, integer);
drop function if exists public._serialize_persona_memory(public.persona_memories);
drop trigger if exists persona_memories_identity_guard on public.persona_memories;
drop function if exists public.guard_persona_memory_identity();
drop table if exists public.persona_memories;

commit;
