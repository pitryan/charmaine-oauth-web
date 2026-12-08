-- Manual rollback only. Export needed events and reverse dependent steps first.
-- Refuses to drop a populated shared_events table.
begin;

-- Keep the empty-table check and DROP atomic with respect to concurrent writes.
lock table public.shared_events in access exclusive mode;
do $$
begin
  if exists (select 1 from public.shared_events) then
    raise exception 'Refusing to drop nonempty shared_events; export and explicitly remove reviewed rows first'
      using errcode = '55000';
  end if;
end;
$$;

drop table public.shared_events restrict;
commit;
