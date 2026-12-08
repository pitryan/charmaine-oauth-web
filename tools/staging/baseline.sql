-- Synthetic empty legacy prerequisite for this staging project only.
-- This is not a production schema dump. Repository migrations follow it.
create table public.charmaine_memories (
  id uuid primary key default gen_random_uuid(),
  memory_key text not null unique,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null, memory_text text not null,
  perspective text not null default 'charmaine',
  period text, school_year text, event_year smallint,
  category text not null default 'slice_of_life',
  people text[] not null default '{}', tags text[] not null default '{}',
  emotion text, clarity text not null default 'clear',
  origin text not null default 'original_fiction',
  canon_status text not null default 'draft'
    check (canon_status in ('draft', 'canon', 'archived', 'au')),
  importance smallint not null default 3 check (importance between 1 and 5),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
comment on table public.charmaine_memories is
  'STAGING ONLY: synthetic empty legacy model; not a verified production schema snapshot';
create index charmaine_memories_owner_id_idx on public.charmaine_memories(owner_id);
alter table public.charmaine_memories enable row level security;
alter table public.charmaine_memories force row level security;
revoke all on public.charmaine_memories from public, anon, authenticated, service_role;
grant select on public.charmaine_memories to authenticated;
create policy staging_owner_oauth_read on public.charmaine_memories
  for select to authenticated using (
    owner_id = (select auth.uid())
    and nullif((select auth.jwt() ->> 'client_id'), '') is not null
  );
