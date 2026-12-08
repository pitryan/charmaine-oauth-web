-- Manual only. Export and deliberately remove reviewed grants/scopes/bindings.
begin;
lock table public.persona_surfaces, public.persona_client_bindings,
  public.shared_event_access, public.shared_event_persona_grants,
  public.persona_perception_grants in access exclusive mode;
do $$
begin
  if exists (select 1 from public.persona_client_bindings)
    or exists (select 1 from public.shared_event_access)
    or exists (select 1 from public.shared_event_persona_grants)
    or exists (select 1 from public.persona_perception_grants) then
    raise exception 'Refusing rollback with access data; export and explicitly remove reviewed rows first'
      using errcode = '55000';
  end if;
  if exists (
    (select surface_id, persona_id from public.persona_surfaces
     except values ('chatgpt', 'syzeline'), ('antigravity', 'syzeline'), ('gemini', 'cryavelle'))
    union all
    (values ('chatgpt', 'syzeline'), ('antigravity', 'syzeline'), ('gemini', 'cryavelle')
     except select surface_id, persona_id from public.persona_surfaces)
  ) then
    raise exception 'Surface catalog differs from seeds; review/export and restore exact seeds before rollback'
      using errcode = '55000';
  end if;
end;
$$;

drop function public.read_visible_persona_perception(uuid) restrict;
drop function public.read_visible_shared_event(uuid) restrict;
drop function public.resolve_persona_caller() restrict;
drop table public.persona_perception_grants restrict;
drop table public.shared_event_persona_grants restrict;
drop table public.shared_event_access restrict;
drop function public.guard_shared_event_access_identity() restrict;
drop table public.persona_client_bindings restrict;
drop table public.persona_surfaces restrict;
commit;
