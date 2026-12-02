-- Step 3: factual events only. No legacy conversion or implicit visibility.
begin;

create table public.shared_events (
  event_id uuid primary key default gen_random_uuid(),
  factual_core text not null check (
    char_length(factual_core) between 1 and 10000
    and factual_core = btrim(factual_core)
    and factual_core !~ '^[[:space:]]*$'
  ),
  occurred_on date check (occurred_on is null or isfinite(occurred_on)),
  location text check (location is null or (
    char_length(location) between 1 and 500
    and location = btrim(location) and location !~ '^[[:space:]]*$'
  )),
  participants text[] not null default '{}' check (
    cardinality(participants) = 0 or (
      array_ndims(participants) = 1 and array_lower(participants, 1) = 1
      and cardinality(participants) <= 100
      and array_position(participants, null) is null
      and array_to_string(participants, '') !~ '^[[:space:]]*$'
      and array_position(participants, '') is null
    )
  ),
  canon_status text not null default 'draft' check (canon_status in ('draft', 'canon')),
  created_at timestamptz not null default now()
);

comment on table public.shared_events is
  'Factual events only. Shared storage does not grant knowledge or access to any persona.';
comment on column public.shared_events.participants is
  'Descriptive participant labels, including humans; not persona IDs, ownership, or access grants.';
comment on column public.shared_events.occurred_on is
  'Known calendar date only; NULL means unknown or less precise. Never invent a date.';

alter table public.shared_events enable row level security;
revoke all on table public.shared_events from public, anon, authenticated, service_role;
-- No seeds, legacy reads/writes, policies, RPCs, routing, or automatic conversion.
commit;
