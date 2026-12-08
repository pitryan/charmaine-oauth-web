-- Rollback Step 5.2: drop per-persona private autobiographical memory RPCs
-- and table. Refuses to drop a populated persona_memories table.
-- Zero legacy charmaine_memories or shared_events rows are touched.

begin;

-- Keep the empty-table check and DROP atomic with respect to concurrent writes.
lock table public.persona_memories in access exclusive mode;
do $$
begin
  if exists (select 1 from public.persona_memories) then
    raise exception 'Refusing to drop nonempty persona_memories; export and explicitly remove reviewed rows first'
      using errcode = '55000';
  end if;
end;
$$;

drop function if exists public.runtime_delete_my_memory(text, text, text) restrict;
drop function if exists public.runtime_correct_my_memory(text, text, text, jsonb) restrict;
drop function if exists public.runtime_promote_my_memory(text, text, text, text) restrict;
drop function if exists public.runtime_create_my_memory(
  text, text, text, text, text, integer, text, text[], text[], text, text, text, integer, uuid, jsonb
) restrict;
drop function if exists public.runtime_list_my_memories(
  text, text, integer, text, text, text, uuid, integer, integer
) restrict;
drop function if exists public.runtime_search_my_memories(text, text, text, uuid, integer) restrict;
drop function if exists public._serialize_persona_memory(public.persona_memories) restrict;
drop trigger if exists persona_memories_identity_guard on public.persona_memories;
drop function if exists public.guard_persona_memory_identity() restrict;
drop table public.persona_memories restrict;

commit;
