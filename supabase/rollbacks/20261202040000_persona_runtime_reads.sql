-- Disable/remove Step 6 consumers first. This step owns no stored data.
-- RESTRICT preserves catalog-tracked dependencies; review external code too.
begin;
drop function public.runtime_read_persona_perception(uuid) restrict;
drop function public.runtime_read_shared_event(uuid) restrict;
drop function public.runtime_persona_caller() restrict;
commit;
