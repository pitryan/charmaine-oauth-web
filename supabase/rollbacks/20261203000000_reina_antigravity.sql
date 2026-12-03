-- Manual rollback only; never delete dependent data automatically.
begin;
lock table public.persona_identities, public.persona_surfaces
  in share row exclusive mode;

do $$
begin
  if not exists (select 1 from public.persona_identities
      where persona_id = 'reina' and display_name = 'Reina Kirana')
    or not exists (select 1 from public.persona_surfaces
      where surface_id = 'antigravity' and persona_id = 'reina') then
    raise exception 'Unexpected Reina identity or Antigravity mapping; review before rollback'
      using errcode = '55000';
  end if;
  if exists (select 1 from public.persona_perceptions where persona_id = 'reina')
    or exists (select 1 from public.shared_event_persona_grants where persona_id = 'reina')
    or exists (select 1 from public.persona_perception_grants where grantee_persona_id = 'reina')
    or exists (select 1 from public.persona_surfaces
      where persona_id = 'reina' and surface_id <> 'antigravity') then
    raise exception 'Reina has dependent data/configuration; explicit review required'
      using errcode = '55000';
  end if;
  -- DELETE has no RESTRICT clause. Existing incoming FKs use RESTRICT; retain
  -- that protection for future dependencies and reject destructive FK actions.
  if exists (select 1 from pg_catalog.pg_constraint
      where contype = 'f' and confrelid = 'public.persona_identities'::regclass
        and confdeltype not in ('a', 'r')) then
    raise exception 'Identity has a non-restrictive delete dependency; review schema before rollback'
      using errcode = '55000';
  end if;
end;
$$;

update public.persona_surfaces set persona_id = 'syzeline'
where surface_id = 'antigravity' and persona_id = 'reina';
-- Unrecognized RESTRICT/NO ACTION FKs still refuse this delete. On failure the
-- entire transaction, including the preceding surface update, must roll back.
delete from public.persona_identities where persona_id = 'reina';
commit;
