-- Step 6.5: identity/configuration only. No memories, perceptions or grants.
begin;
-- Serialize registration/remapping with concurrent administrative writes.
lock table public.persona_identities, public.persona_surfaces
  in share row exclusive mode;

do $$
begin
  if exists (select 1 from public.persona_identities where persona_id = 'reina') then
    raise exception 'Reina already exists; refusing to adopt or overwrite an existing identity'
      using errcode = '55000';
  end if;
  if not exists (select 1 from public.persona_surfaces
      where surface_id = 'antigravity' and persona_id = 'syzeline')
    or not exists (select 1 from public.persona_surfaces
      where surface_id = 'chatgpt' and persona_id = 'syzeline')
    or not exists (select 1 from public.persona_surfaces
      where surface_id = 'gemini' and persona_id = 'cryavelle') then
    raise exception 'Unexpected surface mapping; expected the reviewed Step 5-6 baseline'
      using errcode = '55000';
  end if;
end;
$$;

insert into public.persona_identities(persona_id, display_name)
values ('reina', 'Reina Kirana');
update public.persona_surfaces set persona_id = 'reina'
where surface_id = 'antigravity' and persona_id = 'syzeline';
-- Existing client bindings still point at their original surface; all
-- Antigravity clients now resolve to Reina. Existing Syzeline/Cry grants stay
-- with those identities and are NOT copied to Reina. API privileges unchanged.
commit;
