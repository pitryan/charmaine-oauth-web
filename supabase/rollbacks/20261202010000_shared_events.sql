-- Manual rollback only. Export needed events and reverse dependent steps first.
begin;
drop table public.shared_events restrict;
commit;
