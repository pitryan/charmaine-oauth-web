-- Step 2: platform-independent identity metadata only.
-- Legacy memory rows, policies, grants, RPCs and MCP behavior stay unchanged.
-- See docs/LEGACY_MEMORY_FREEZE.md and docs/IDENTITY_REGISTRY.md.

begin;

-- Deliberately fail on an existing relation instead of silently accepting an
-- incompatible registry or overwriting identities. Apply once via migrations.
create table public.persona_identities (
  persona_id text primary key
    constraint persona_identities_id_check check (
      char_length(persona_id) between 1 and 64
      and persona_id collate "C" ~ '^[a-z][a-z0-9_]*$'
    ),
  display_name text not null
    constraint persona_identities_display_name_check check (
      display_name = btrim(display_name)
      and char_length(display_name) between 1 and 120
      and display_name !~ '^[[:space:]]*$'
    )
);

comment on table public.persona_identities is
  'Persona identity metadata only; not authentication, ownership or memory visibility';
comment on column public.persona_identities.persona_id is
  'Stable platform-independent identifier; not a legacy perspective value or OAuth client ID';
comment on column public.persona_identities.display_name is
  'Human-readable label; never use as an authorization or routing key';

-- This foundation has no runtime consumers yet. Revoke Supabase default
-- grants, including service_role: BYPASSRLS alone must not grant table access.
alter table public.persona_identities enable row level security;
revoke all on table public.persona_identities
  from public, anon, authenticated, service_role;
-- No policies, RPCs, triggers, foreign keys, or client-facing grants in Step 2.

insert into public.persona_identities (persona_id, display_name) values
  ('syzeline', 'Syzeline'),
  ('cryavelle', 'Cryavelle');

commit;
