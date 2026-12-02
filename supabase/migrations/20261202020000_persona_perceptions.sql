-- Step 4: one subjective interpretation per event/persona, draft by default.
-- No legacy reads/writes, event copies, runtime access, or automatic promotion.
-- See docs/PERSONA_PERCEPTIONS.md for the event-only grounding boundary.
begin;

create table public.persona_perceptions (
  perception_id uuid primary key default gen_random_uuid(),
  shared_event_id uuid not null references public.shared_events(event_id)
    on update restrict on delete restrict,
  persona_id text not null references public.persona_identities(persona_id)
    on update restrict on delete restrict,
  interpretation text not null check (
    char_length(interpretation) between 1 and 10000
    and interpretation = btrim(interpretation)
    and interpretation !~ '^[[:space:]]*$'
  ),
  canon_status text not null default 'draft'
    check (canon_status in ('draft', 'canon')),
  created_at timestamptz not null default now(),
  constraint persona_perceptions_event_persona_key
    unique (shared_event_id, persona_id)
);

-- The pair index starts with shared_event_id; support the other FK lookup too.
create index persona_perceptions_persona_id_idx
  on public.persona_perceptions(persona_id);

comment on table public.persona_perceptions is
  'Subjective interpretation attributed to one persona, grounded only in its shared event. No implied participation, ownership, or visibility.';
comment on column public.persona_perceptions.shared_event_id is
  'Required primary and sole supported grounding source in Step 4. Additional event or legacy context is not supported yet.';
comment on column public.persona_perceptions.persona_id is
  'Explicit immutable attribution, never inferred from event participants, reader, platform, or legacy perspective.';
comment on column public.persona_perceptions.interpretation is
  'Subjective interpretation only; facts remain in shared_events. SQL validates shape, not truth or semantic grounding.';
comment on column public.persona_perceptions.canon_status is
  'Draft unless explicitly reviewed and changed by an administrator; independent of event and other persona statuses.';
comment on column public.persona_perceptions.created_at is
  'Insertion timestamp, not the event date or a revision history.';

-- A valid different FK must not silently reattribute an existing perception.
-- Invoker rights only: this guard reads/writes no other table.
create function public.guard_persona_perception_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.perception_id is distinct from old.perception_id
    or new.shared_event_id is distinct from old.shared_event_id
    or new.persona_id is distinct from old.persona_id then
    raise exception 'Perception identity and event/persona attribution are immutable'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger persona_perceptions_identity_guard
before update on public.persona_perceptions
for each row execute function public.guard_persona_perception_identity();

alter table public.persona_perceptions enable row level security;
revoke all on table public.persona_perceptions
  from public, anon, authenticated, service_role;
revoke all on function public.guard_persona_perception_identity()
  from public, anon, authenticated, service_role;
-- No seeds, policies, client-facing RPCs, routing, or production write path.
commit;
