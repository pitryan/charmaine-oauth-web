-- Rollback Step 8: remove multi-persona write path RPCs, tables, and additive columns.
begin;

drop function if exists public.runtime_canonize_my_perception(uuid, integer, text, text) restrict;
drop function if exists public.runtime_canonize_shared_event(uuid, integer, text, text) restrict;
drop function if exists public.runtime_approve_shared_event(uuid, integer, text) restrict;
drop function if exists public.runtime_set_my_perception_grant(uuid, text, boolean) restrict;
drop function if exists public.runtime_upsert_my_perception(uuid, text, integer, boolean) restrict;
drop function if exists public.runtime_set_shared_event_grant(uuid, text, boolean) restrict;
drop function if exists public.runtime_update_shared_event(uuid, integer, text, date, boolean, text, boolean, text[], text[], boolean) restrict;
drop function if exists public.runtime_create_shared_event(text, date, text, text[], text[], text[]) restrict;
drop function if exists public.runtime_list_event_perceptions(uuid) restrict;
drop function if exists public.runtime_list_shared_events(text, text, integer, integer) restrict;
drop function if exists public._serialize_persona_perception(uuid, text) restrict;
drop function if exists public._serialize_shared_event(uuid, text) restrict;

drop table if exists public.constellia_audit_log restrict;
drop table if exists public.shared_event_approvals restrict;
drop table if exists public.shared_event_required_approvers restrict;

alter table public.persona_perceptions
  drop column if exists canon_assurance restrict,
  drop column if exists canonized_at restrict,
  drop column if exists updated_at restrict,
  drop column if exists version restrict;

alter table public.shared_events
  drop column if exists canon_assurance restrict,
  drop column if exists canonized_at restrict,
  drop column if exists updated_at restrict,
  drop column if exists updated_by_persona_id restrict,
  drop column if exists created_by_persona_id restrict,
  drop column if exists version restrict;

commit;
