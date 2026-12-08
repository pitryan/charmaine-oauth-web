-- Manual rollback only, outside forward migrations. Export/review data first.
begin;

-- Keep the empty-table check and DROP atomic with respect to concurrent writes.
lock table public.persona_perceptions in access exclusive mode;
do $$
begin
  if exists (select 1 from public.persona_perceptions) then
    raise exception 'Refusing to drop nonempty persona_perceptions; export and explicitly remove reviewed rows first'
      using errcode = '55000';
  end if;
end;
$$;

-- RESTRICT also protects future FK/view/function dependencies. Never CASCADE.
drop table public.persona_perceptions restrict;
drop function public.guard_persona_perception_identity() restrict;
commit;
