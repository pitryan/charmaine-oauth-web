-- Step 5: administrator-only caller/visibility foundation. No runtime grants.
-- No changes to legacy or Step 2-4 records, columns, policies, or grants.
begin;

create table public.persona_surfaces (
  surface_id text primary key check (
    char_length(surface_id) between 1 and 64
    and surface_id collate "C" ~ '^[a-z][a-z0-9_]*$'
  ),
  persona_id text not null references public.persona_identities(persona_id)
    on update restrict on delete restrict
);

create table public.persona_client_bindings (
  issuer text not null check (
    char_length(issuer) between 1 and 2048 and issuer = btrim(issuer)
    and issuer !~ '[[:space:]]'
  ),
  client_id text not null check (
    char_length(client_id) between 1 and 512 and client_id = btrim(client_id)
    and client_id !~ '[[:space:]]'
  ),
  surface_id text not null references public.persona_surfaces(surface_id)
    on update restrict on delete restrict,
  primary key (issuer, client_id)
);

-- Account scope is separate from persona attribution. Missing scope denies all.
create table public.shared_event_access (
  shared_event_id uuid primary key references public.shared_events(event_id)
    on update restrict on delete restrict,
  owner_issuer text not null check (
    char_length(owner_issuer) between 1 and 2048
    and owner_issuer = btrim(owner_issuer) and owner_issuer !~ '[[:space:]]'
  ),
  owner_subject_id uuid not null
);

-- Explicit event audience; even a perception's owner needs event access.
create table public.shared_event_persona_grants (
  shared_event_id uuid not null references public.shared_event_access(shared_event_id)
    on update restrict on delete restrict,
  persona_id text not null references public.persona_identities(persona_id)
    on update restrict on delete restrict,
  primary key (shared_event_id, persona_id)
);

-- Additional readers only. Ownership stays on persona_perceptions.persona_id.
create table public.persona_perception_grants (
  perception_id uuid not null references public.persona_perceptions(perception_id)
    on update restrict on delete restrict,
  grantee_persona_id text not null references public.persona_identities(persona_id)
    on update restrict on delete restrict,
  primary key (perception_id, grantee_persona_id)
);

create index persona_surfaces_persona_idx on public.persona_surfaces(persona_id);
create index persona_client_bindings_surface_idx on public.persona_client_bindings(surface_id);
create index shared_event_persona_grants_persona_idx on public.shared_event_persona_grants(persona_id);
create index persona_perception_grants_persona_idx on public.persona_perception_grants(grantee_persona_id);

comment on table public.persona_surfaces is
  'Stable surface-to-persona catalog; not proof of caller identity. Multiple surfaces may map to one persona.';
comment on table public.persona_client_bindings is
  'Administrator-approved exact issuer/client ID mapping. Never self-register from prompt, headers, client display name, or unverified JWT.';
comment on table public.shared_event_access is
  'Account scope is the exact issuer/subject pair; no backfill. Missing scope denies access. Equal subject IDs at different issuers are different accounts.';
comment on table public.shared_event_persona_grants is
  'Explicit event audience within its account scope. Does not grant another persona perception access.';
comment on table public.persona_perception_grants is
  'Explicit additional perception reader; effective only with event access in the same account. No ownership transfer or implicit event grant.';

create function public.guard_shared_event_access_identity()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if new.shared_event_id is distinct from old.shared_event_id
    or new.owner_issuer is distinct from old.owner_issuer
    or new.owner_subject_id is distinct from old.owner_subject_id then
    raise exception 'Event account scope is immutable; reviewed replacement required'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger shared_event_access_identity_guard
before update on public.shared_event_access for each row
execute function public.guard_shared_event_access_identity();

-- No identity arguments: callers cannot select a persona or surface through a
-- tool parameter. auth.jwt()/uid() are trusted ONLY behind a verified gateway.
-- Direct SQL administrators can simulate claims; these helpers do not verify JWTs.
create function public.resolve_persona_caller()
returns table (subject_id uuid, issuer text, client_id text, surface_id text, persona_id text)
language sql stable set search_path = pg_catalog as $$
  select auth.uid(), b.issuer, b.client_id, b.surface_id, s.persona_id
  from public.persona_client_bindings b
  join public.persona_surfaces s on s.surface_id = b.surface_id
  where b.issuer = auth.jwt() ->> 'iss'
    and b.client_id = auth.jwt() ->> 'client_id'
    and auth.jwt() ->> 'role' = 'authenticated'
    and auth.uid() is not null
    and auth.jwt() ->> 'sub' = auth.uid()::text;
$$;

create function public.read_visible_shared_event(p_event_id uuid)
returns table (
  event_id uuid, factual_core text, occurred_on date, location text,
  participants text[], canon_status text, created_at timestamptz,
  reader_persona_id text
)
language sql stable set search_path = pg_catalog as $$
  select e.event_id, e.factual_core, e.occurred_on, e.location,
    e.participants, e.canon_status, e.created_at, c.persona_id
  from public.resolve_persona_caller() c
  join public.shared_event_access a
    on a.owner_subject_id = c.subject_id and a.owner_issuer = c.issuer
  join public.shared_event_persona_grants g
    on g.shared_event_id = a.shared_event_id and g.persona_id = c.persona_id
  join public.shared_events e on e.event_id = a.shared_event_id
  where e.event_id = p_event_id;
$$;

create function public.read_visible_persona_perception(p_perception_id uuid)
returns table (
  perception_id uuid, shared_event_id uuid, owner_persona_id text,
  reader_persona_id text, access_basis text, grounding_source text,
  interpretation text, canon_status text, created_at timestamptz
)
language sql stable set search_path = pg_catalog as $$
  select p.perception_id, p.shared_event_id, p.persona_id, e.reader_persona_id,
    case when p.persona_id = e.reader_persona_id then 'owner' else 'explicit_grant' end,
    'shared_event'::text, p.interpretation, p.canon_status, p.created_at
  from public.persona_perceptions p
  join lateral public.read_visible_shared_event(p.shared_event_id) e on true
  where p.perception_id = p_perception_id
    and (p.persona_id = e.reader_persona_id or exists (
      select 1 from public.persona_perception_grants g
      where g.perception_id = p.perception_id
        and g.grantee_persona_id = e.reader_persona_id
    ));
$$;

alter table public.persona_surfaces enable row level security;
alter table public.persona_client_bindings enable row level security;
alter table public.shared_event_access enable row level security;
alter table public.shared_event_persona_grants enable row level security;
alter table public.persona_perception_grants enable row level security;
revoke all on table public.persona_surfaces, public.persona_client_bindings,
  public.shared_event_access, public.shared_event_persona_grants,
  public.persona_perception_grants from public, anon, authenticated, service_role;
revoke all on function public.guard_shared_event_access_identity(),
  public.resolve_persona_caller(), public.read_visible_shared_event(uuid),
  public.read_visible_persona_perception(uuid)
  from public, anon, authenticated, service_role;

insert into public.persona_surfaces(surface_id, persona_id) values
  ('chatgpt', 'syzeline'), ('antigravity', 'syzeline'), ('gemini', 'cryavelle');
-- No OAuth client IDs, scopes, or grants are seeded. No automatic legacy alias.
commit;
