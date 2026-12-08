-- Rollback Step 8: remove multi-persona write path RPCs, tables, and additive columns.
-- Refuses to run when Step 8 tables or additive metadata columns contain data.

begin;

-- Keep empty/metadata checks and destructive drops atomic against concurrent writes.
lock table
  public.constellia_audit_log,
  public.shared_event_approvals,
  public.shared_event_required_approvers,
  public.shared_events,
  public.persona_perceptions
  in access exclusive mode;

do $$
begin
  if exists (select 1 from public.constellia_audit_log)
    or exists (select 1 from public.shared_event_approvals)
    or exists (select 1 from public.shared_event_required_approvers)
  then
    raise exception 'Refusing Step 8 rollback with populated audit/approval/approver rows; export and explicitly remove reviewed rows first'
      using errcode = '55000';
  end if;

  if exists (
    select 1
    from public.shared_events
    where version > 1
       or created_by_persona_id is not null
       or updated_by_persona_id is not null
       or canonized_at is not null
       or canon_assurance is not null
  ) then
    raise exception 'Refusing Step 8 rollback because shared_events contains Step 8 provenance/version metadata; export first'
      using errcode = '55000';
  end if;

  if exists (
    select 1
    from public.persona_perceptions
    where version > 1
       or canonized_at is not null
       or canon_assurance is not null
  ) then
    raise exception 'Refusing Step 8 rollback because persona_perceptions contains Step 8 version/canon metadata; export first'
      using errcode = '55000';
  end if;
end;
$$;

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
drop function if exists public._serialize_shared_event(uuid) restrict;

drop table public.constellia_audit_log restrict;
drop table public.shared_event_approvals restrict;
drop table public.shared_event_required_approvers restrict;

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
