-- Step 6: narrow authenticated read RPCs. No base-table grants or writes.
-- PostgREST must validate the bearer JWT before establishing auth context.
begin;

create function public.runtime_persona_caller()
returns table (
  subject_id uuid, issuer text, client_id text, surface_id text, persona_id text,
  access_scope text
)
language plpgsql stable security definer set search_path = pg_catalog as $$
declare
  claims jsonb := auth.jwt();
begin
  -- Also enforce these at the RPC boundary, not only in the MCP adapter.
  if claims ->> 'role' is distinct from 'authenticated'
    or coalesce(claims ->> 'sub', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or jsonb_typeof(claims -> 'exp') is distinct from 'number' then
    return;
  end if;
  if (claims ->> 'exp')::numeric <= extract(epoch from statement_timestamp()) then
    return;
  end if;
  if claims -> 'aud' is distinct from '"authenticated"'::jsonb then
    if jsonb_typeof(claims -> 'aud') is distinct from 'array' then return; end if;
    if not (claims -> 'aud' @> '["authenticated"]'::jsonb)
      or exists (select 1 from jsonb_array_elements(claims -> 'aud') a
        where jsonb_typeof(a.value) <> 'string') then return; end if;
  end if;
  -- Only Step 5 resolves surface/persona and approves issuer/client bindings.
  return query select c.*, 'multi_persona:read'::text
    from public.resolve_persona_caller() c;
end;
$$;

create function public.runtime_read_shared_event(p_event_id uuid)
returns jsonb language sql stable security definer set search_path = pg_catalog
begin atomic
  select jsonb_build_object('caller', to_jsonb(c), 'event', to_jsonb(e))
  from public.runtime_persona_caller() c
  join public.read_visible_shared_event(p_event_id) e
    on e.reader_persona_id = c.persona_id;
end;

create function public.runtime_read_persona_perception(p_perception_id uuid)
returns jsonb language sql stable security definer set search_path = pg_catalog
begin atomic
  select jsonb_build_object('caller', to_jsonb(c), 'perception', to_jsonb(p))
  from public.runtime_persona_caller() c
  join public.read_visible_persona_perception(p_perception_id) p
    on p.reader_persona_id = c.persona_id;
end;

comment on function public.runtime_persona_caller() is
  'Read-only caller context from gateway-verified claims and Step 5 bindings; no caller-selected identity. Not a JWT verifier.';
comment on function public.runtime_read_shared_event(uuid) is
  'Read-only event RPC; rechecks current caller and Step 5 access in the same statement. No direct table grants.';
comment on function public.runtime_read_persona_perception(uuid) is
  'Read-only perception RPC; retains original owner, reader, and event grounding. Missing and denied return NULL.';

revoke all on function public.runtime_persona_caller(),
  public.runtime_read_shared_event(uuid), public.runtime_read_persona_perception(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.runtime_persona_caller(),
  public.runtime_read_shared_event(uuid), public.runtime_read_persona_perception(uuid)
  to authenticated;
-- Step 2-5 functions/tables/ACLs and all legacy objects remain unchanged.
commit;
