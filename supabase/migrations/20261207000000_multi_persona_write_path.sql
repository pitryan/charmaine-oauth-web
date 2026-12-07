-- Step 8: additive multi-persona write path, consensus approvals, and audit log.
-- Preserves Step 2-6.5 tables, legacy charmaine_memories, and Step 6 read RPCs.
begin;

alter table public.shared_events
  add column version integer not null default 1 check (version >= 1),
  add column created_by_persona_id text references public.persona_identities(persona_id)
    on update restrict on delete restrict,
  add column updated_by_persona_id text references public.persona_identities(persona_id)
    on update restrict on delete restrict,
  add column updated_at timestamptz not null default now(),
  add column canonized_at timestamptz,
  add column canon_assurance text check (
    canon_assurance is null or canon_assurance in ('persona_reported', 'web_verified')
  );

alter table public.persona_perceptions
  add column version integer not null default 1 check (version >= 1),
  add column updated_at timestamptz not null default now(),
  add column canonized_at timestamptz,
  add column canon_assurance text check (
    canon_assurance is null or canon_assurance in ('persona_reported', 'web_verified')
  );

-- Required consensus approvers are distinct from read-only audience grants.
create table public.shared_event_required_approvers (
  shared_event_id uuid not null references public.shared_events(event_id)
    on update restrict on delete restrict,
  persona_id text not null references public.persona_identities(persona_id)
    on update restrict on delete restrict,
  primary key (shared_event_id, persona_id)
);

create index shared_event_required_approvers_persona_idx
  on public.shared_event_required_approvers(persona_id);

-- Per-persona approval tied to a specific event version.
create table public.shared_event_approvals (
  shared_event_id uuid not null references public.shared_events(event_id)
    on update restrict on delete restrict,
  persona_id text not null references public.persona_identities(persona_id)
    on update restrict on delete restrict,
  approved_version integer not null check (approved_version >= 1),
  assurance text not null check (assurance in ('persona_reported', 'web_verified')),
  approved_at timestamptz not null default now(),
  note text check (note is null or (
    char_length(note) between 1 and 1000
    and note = btrim(note)
    and note !~ '^[[:space:]]*$'
  )),
  primary key (shared_event_id, persona_id)
);

create index shared_event_approvals_persona_idx
  on public.shared_event_approvals(persona_id);

-- Append-only audit log for multi-persona mutations and canonization.
create table public.constellia_audit_log (
  audit_id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in (
    'shared_event',
    'persona_perception',
    'shared_event_grant',
    'persona_perception_grant'
  )),
  target_id uuid not null,
  action text not null check (action in (
    'create_draft',
    'update_draft',
    'correct_canon',
    'share_grant',
    'revoke_grant',
    'update_required_approvers',
    'approve_version',
    'canonize'
  )),
  actor_subject_id uuid not null,
  actor_issuer text not null check (
    char_length(actor_issuer) between 1 and 2048
    and actor_issuer = btrim(actor_issuer)
    and actor_issuer !~ '[[:space:]]'
  ),
  actor_persona_id text not null references public.persona_identities(persona_id)
    on update restrict on delete restrict,
  assurance text check (
    assurance is null or assurance in ('persona_reported', 'web_verified')
  ),
  target_version integer check (target_version is null or target_version >= 1),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index constellia_audit_log_target_idx
  on public.constellia_audit_log(target_type, target_id, created_at desc);

alter table public.shared_event_required_approvers enable row level security;
alter table public.shared_event_approvals enable row level security;
alter table public.constellia_audit_log enable row level security;

revoke all on table public.shared_event_required_approvers,
  public.shared_event_approvals,
  public.constellia_audit_log
  from public, anon, authenticated, service_role;

-- Internal helper to serialize a visible shared event with Step 8 metadata.
create function public._serialize_shared_event(
  p_event_id uuid,
  p_reader_persona_id text
)
returns jsonb
language sql
stable
set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'event_id', e.event_id,
    'factual_core', e.factual_core,
    'occurred_on', e.occurred_on,
    'location', e.location,
    'participants', e.participants,
    'canon_status', e.canon_status,
    'version', e.version,
    'created_by_persona_id', e.created_by_persona_id,
    'updated_by_persona_id', e.updated_by_persona_id,
    'created_at', e.created_at,
    'updated_at', e.updated_at,
    'canonized_at', e.canonized_at,
    'canon_assurance', e.canon_assurance,
    'required_approvers', coalesce((
      select jsonb_agg(ra.persona_id order by ra.persona_id)
      from public.shared_event_required_approvers ra
      where ra.shared_event_id = e.event_id
    ), '[]'::jsonb),
    'approved_by_for_current_version', coalesce((
      select jsonb_agg(ap.persona_id order by ap.persona_id)
      from public.shared_event_approvals ap
      where ap.shared_event_id = e.event_id
        and ap.approved_version = e.version
    ), '[]'::jsonb),
    'reader_persona_id', p_reader_persona_id
  )
  from public.shared_events e
  where e.event_id = p_event_id;
$$;

create function public._serialize_persona_perception(
  p_perception_id uuid,
  p_reader_persona_id text
)
returns jsonb
language sql
stable
set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'perception_id', p.perception_id,
    'shared_event_id', p.shared_event_id,
    'owner_persona_id', p.persona_id,
    'reader_persona_id', p_reader_persona_id,
    'access_basis', case
      when p.persona_id = p_reader_persona_id then 'owner'
      else 'explicit_grant'
    end,
    'grounding_source', 'shared_event',
    'interpretation', p.interpretation,
    'canon_status', p.canon_status,
    'version', p.version,
    'created_at', p.created_at,
    'updated_at', p.updated_at,
    'canonized_at', p.canonized_at,
    'canon_assurance', p.canon_assurance
  )
  from public.persona_perceptions p
  where p.perception_id = p_perception_id;
$$;

create function public.runtime_list_shared_events(
  p_canon_status text default null,
  p_query text default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_total integer;
  v_events jsonb;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found then
    return null;
  end if;
  if p_canon_status is not null and p_canon_status not in ('draft', 'canon') then
    return null;
  end if;

  select count(*)::integer into v_total
  from public.shared_event_access a
  join public.shared_event_persona_grants g
    on g.shared_event_id = a.shared_event_id
    and g.persona_id = v_caller.persona_id
  join public.shared_events e
    on e.event_id = a.shared_event_id
  where a.owner_subject_id = v_caller.subject_id
    and a.owner_issuer = v_caller.issuer
    and (p_canon_status is null or e.canon_status = p_canon_status)
    and (
      v_query is null
      or position(lower(v_query) in lower(e.factual_core)) > 0
      or (e.location is not null and position(lower(v_query) in lower(e.location)) > 0)
    );

  select coalesce(jsonb_agg(sub.payload order by sub.updated_at desc, sub.created_at desc), '[]'::jsonb)
  into v_events
  from (
    select
      public._serialize_shared_event(e.event_id, v_caller.persona_id) as payload,
      e.updated_at,
      e.created_at
    from public.shared_event_access a
    join public.shared_event_persona_grants g
      on g.shared_event_id = a.shared_event_id
      and g.persona_id = v_caller.persona_id
    join public.shared_events e
      on e.event_id = a.shared_event_id
    where a.owner_subject_id = v_caller.subject_id
      and a.owner_issuer = v_caller.issuer
      and (p_canon_status is null or e.canon_status = p_canon_status)
      and (
        v_query is null
        or position(lower(v_query) in lower(e.factual_core)) > 0
        or (e.location is not null and position(lower(v_query) in lower(e.location)) > 0)
      )
    order by e.updated_at desc, e.created_at desc
    limit v_limit offset v_offset
  ) sub;

  return jsonb_build_object(
    'caller', to_jsonb(v_caller),
    'total', v_total,
    'events', v_events
  );
end;
$$;

create function public.runtime_list_event_perceptions(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_event record;
  v_perceptions jsonb;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found or p_event_id is null then
    return null;
  end if;

  select * into v_event from public.read_visible_shared_event(p_event_id);
  if not found then
    return null;
  end if;

  select coalesce(jsonb_agg(
    public._serialize_persona_perception(p.perception_id, v_caller.persona_id)
    order by (p.persona_id = v_caller.persona_id) desc, p.created_at asc
  ), '[]'::jsonb)
  into v_perceptions
  from public.persona_perceptions p
  where p.shared_event_id = p_event_id
    and (
      p.persona_id = v_caller.persona_id
      or exists (
        select 1 from public.persona_perception_grants g
        where g.perception_id = p.perception_id
          and g.grantee_persona_id = v_caller.persona_id
      )
    );

  return jsonb_build_object(
    'caller', to_jsonb(v_caller),
    'event_id', p_event_id,
    'perceptions', v_perceptions
  );
end;
$$;

create function public.runtime_create_shared_event(
  p_factual_core text,
  p_occurred_on date default null,
  p_location text default null,
  p_participants text[] default '{}',
  p_grant_personas text[] default '{}',
  p_required_approvers text[] default '{}'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_event_id uuid;
  v_required text[];
  v_grants text[];
  v_pid text;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found then
    return null;
  end if;

  -- Determine required approvers (defaults to caller only when omitted/empty).
  if p_required_approvers is null or cardinality(p_required_approvers) = 0 then
    v_required := array[v_caller.persona_id];
  else
    select array_agg(distinct x order by x)
    into v_required
    from unnest(p_required_approvers) as x;
  end if;

  if v_required is null or cardinality(v_required) = 0 then
    return null;
  end if;

  -- Validate every required approver exists in persona_identities.
  foreach v_pid in array v_required loop
    if not exists (select 1 from public.persona_identities where persona_id = v_pid) then
      return null;
    end if;
  end loop;

  -- Audience grants always include caller and all required approvers.
  select array_agg(distinct x order by x)
  into v_grants
  from unnest(
    array[v_caller.persona_id]
    || coalesce(p_grant_personas, '{}'::text[])
    || v_required
  ) as x;

  foreach v_pid in array v_grants loop
    if not exists (select 1 from public.persona_identities where persona_id = v_pid) then
      return null;
    end if;
  end loop;

  insert into public.shared_events (
    factual_core,
    occurred_on,
    location,
    participants,
    canon_status,
    version,
    created_by_persona_id,
    updated_by_persona_id
  ) values (
    btrim(p_factual_core),
    p_occurred_on,
    case when p_location is null then null else btrim(p_location) end,
    coalesce(p_participants, '{}'::text[]),
    'draft',
    1,
    v_caller.persona_id,
    v_caller.persona_id
  )
  returning event_id into v_event_id;

  insert into public.shared_event_access (shared_event_id, owner_issuer, owner_subject_id)
  values (v_event_id, v_caller.issuer, v_caller.subject_id);

  insert into public.shared_event_persona_grants (shared_event_id, persona_id)
  select v_event_id, x from unnest(v_grants) as x;

  insert into public.shared_event_required_approvers (shared_event_id, persona_id)
  select v_event_id, x from unnest(v_required) as x;

  insert into public.constellia_audit_log (
    target_type, target_id, action,
    actor_subject_id, actor_issuer, actor_persona_id,
    target_version, details
  ) values (
    'shared_event', v_event_id, 'create_draft',
    v_caller.subject_id, v_caller.issuer, v_caller.persona_id,
    1, jsonb_build_object('grants', v_grants, 'required_approvers', v_required)
  );

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'event', public._serialize_shared_event(v_event_id, v_caller.persona_id)
  );
end;
$$;

create function public.runtime_update_shared_event(
  p_event_id uuid,
  p_expected_version integer,
  p_factual_core text default null,
  p_occurred_on date default null,
  p_clear_occurred_on boolean default false,
  p_location text default null,
  p_clear_location boolean default false,
  p_participants text[] default null,
  p_required_approvers text[] default null,
  p_confirm_reopen_canon boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_event record;
  v_required text[];
  v_pid text;
  v_new_version integer;
  v_was_canon boolean;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found or p_event_id is null or p_expected_version is null then
    return null;
  end if;

  select e.* into v_event
  from public.shared_event_access a
  join public.shared_event_persona_grants g
    on g.shared_event_id = a.shared_event_id
    and g.persona_id = v_caller.persona_id
  join public.shared_events e
    on e.event_id = a.shared_event_id
  where a.shared_event_id = p_event_id
    and a.owner_subject_id = v_caller.subject_id
    and a.owner_issuer = v_caller.issuer
  for update of e;

  if not found then
    return null;
  end if;

  if v_event.version <> p_expected_version then
    return jsonb_build_object(
      'status', 'version_conflict',
      'caller', to_jsonb(v_caller),
      'current_version', v_event.version
    );
  end if;

  v_was_canon := (v_event.canon_status = 'canon');
  if v_was_canon and not coalesce(p_confirm_reopen_canon, false) then
    return jsonb_build_object(
      'status', 'canon_reopen_required',
      'caller', to_jsonb(v_caller),
      'current_version', v_event.version
    );
  end if;

  if p_factual_core is null
    and p_occurred_on is null
    and not coalesce(p_clear_occurred_on, false)
    and p_location is null
    and not coalesce(p_clear_location, false)
    and p_participants is null
    and p_required_approvers is null then
    return null;
  end if;

  if p_required_approvers is not null then
    select array_agg(distinct x order by x)
    into v_required
    from unnest(p_required_approvers) as x;

    if v_required is null or cardinality(v_required) = 0 then
      return null;
    end if;

    foreach v_pid in array v_required loop
      if not exists (select 1 from public.persona_identities where persona_id = v_pid) then
        return null;
      end if;
    end loop;

    delete from public.shared_event_required_approvers
    where shared_event_id = p_event_id;

    insert into public.shared_event_required_approvers (shared_event_id, persona_id)
    select p_event_id, x from unnest(v_required) as x;

    -- Ensure every required approver can read the event they must approve.
    insert into public.shared_event_persona_grants (shared_event_id, persona_id)
    select p_event_id, x from unnest(v_required) as x
    on conflict (shared_event_id, persona_id) do nothing;
  end if;

  v_new_version := v_event.version + 1;

  update public.shared_events
  set
    factual_core = case
      when p_factual_core is null then factual_core
      else btrim(p_factual_core)
    end,
    occurred_on = case
      when coalesce(p_clear_occurred_on, false) then null
      when p_occurred_on is not null then p_occurred_on
      else occurred_on
    end,
    location = case
      when coalesce(p_clear_location, false) then null
      when p_location is not null then btrim(p_location)
      else location
    end,
    participants = coalesce(p_participants, participants),
    canon_status = 'draft',
    canonized_at = null,
    canon_assurance = null,
    version = v_new_version,
    updated_by_persona_id = v_caller.persona_id,
    updated_at = now()
  where event_id = p_event_id;

  -- Invalidate prior approvals whenever content or required_approvers changes.
  delete from public.shared_event_approvals
  where shared_event_id = p_event_id;

  insert into public.constellia_audit_log (
    target_type, target_id, action,
    actor_subject_id, actor_issuer, actor_persona_id,
    target_version, details
  ) values (
    'shared_event',
    p_event_id,
    case when v_was_canon then 'correct_canon' else 'update_draft' end,
    v_caller.subject_id, v_caller.issuer, v_caller.persona_id,
    v_new_version,
    jsonb_build_object(
      'previous_version', v_event.version,
      'updated_required_approvers', p_required_approvers is not null
    )
  );

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'event', public._serialize_shared_event(p_event_id, v_caller.persona_id)
  );
end;
$$;

create function public.runtime_set_shared_event_grant(
  p_event_id uuid,
  p_grantee_persona_id text,
  p_grant boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_event record;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found or p_event_id is null or p_grantee_persona_id is null or p_grant is null then
    return null;
  end if;

  if not exists (select 1 from public.persona_identities where persona_id = p_grantee_persona_id) then
    return null;
  end if;

  select * into v_event from public.read_visible_shared_event(p_event_id);
  if not found then
    return null;
  end if;

  if p_grant then
    insert into public.shared_event_persona_grants (shared_event_id, persona_id)
    values (p_event_id, p_grantee_persona_id)
    on conflict (shared_event_id, persona_id) do nothing;
  else
    -- Cannot revoke read access from a persona that is still a required approver.
    if exists (
      select 1 from public.shared_event_required_approvers
      where shared_event_id = p_event_id
        and persona_id = p_grantee_persona_id
    ) then
      return jsonb_build_object(
        'status', 'required_approver_locked',
        'caller', to_jsonb(v_caller)
      );
    end if;

    delete from public.shared_event_persona_grants
    where shared_event_id = p_event_id
      and persona_id = p_grantee_persona_id;
  end if;

  insert into public.constellia_audit_log (
    target_type, target_id, action,
    actor_subject_id, actor_issuer, actor_persona_id,
    details
  ) values (
    'shared_event_grant', p_event_id,
    case when p_grant then 'share_grant' else 'revoke_grant' end,
    v_caller.subject_id, v_caller.issuer, v_caller.persona_id,
    jsonb_build_object('grantee_persona_id', p_grantee_persona_id)
  );

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'event_id', p_event_id,
    'grantee_persona_id', p_grantee_persona_id,
    'granted', p_grant
  );
end;
$$;

create function public.runtime_upsert_my_perception(
  p_event_id uuid,
  p_interpretation text,
  p_expected_version integer default null,
  p_confirm_reopen_canon boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_event record;
  v_existing record;
  v_perception_id uuid;
  v_new_version integer;
  v_was_canon boolean := false;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found or p_event_id is null or p_interpretation is null then
    return null;
  end if;

  select * into v_event from public.read_visible_shared_event(p_event_id);
  if not found then
    return null;
  end if;

  select * into v_existing
  from public.persona_perceptions
  where shared_event_id = p_event_id
    and persona_id = v_caller.persona_id
  for update;

  if not found then
    if p_expected_version is not null and p_expected_version <> 1 then
      return jsonb_build_object(
        'status', 'version_conflict',
        'caller', to_jsonb(v_caller),
        'current_version', 0
      );
    end if;

    insert into public.persona_perceptions (
      shared_event_id, persona_id, interpretation, canon_status, version
    ) values (
      p_event_id, v_caller.persona_id, btrim(p_interpretation), 'draft', 1
    )
    returning perception_id into v_perception_id;

    insert into public.constellia_audit_log (
      target_type, target_id, action,
      actor_subject_id, actor_issuer, actor_persona_id,
      target_version, details
    ) values (
      'persona_perception', v_perception_id, 'create_draft',
      v_caller.subject_id, v_caller.issuer, v_caller.persona_id,
      1, jsonb_build_object('shared_event_id', p_event_id)
    );
  else
    if p_expected_version is null or v_existing.version <> p_expected_version then
      return jsonb_build_object(
        'status', 'version_conflict',
        'caller', to_jsonb(v_caller),
        'current_version', v_existing.version
      );
    end if;

    v_was_canon := (v_existing.canon_status = 'canon');
    if v_was_canon and not coalesce(p_confirm_reopen_canon, false) then
      return jsonb_build_object(
        'status', 'canon_reopen_required',
        'caller', to_jsonb(v_caller),
        'current_version', v_existing.version
      );
    end if;

    v_perception_id := v_existing.perception_id;
    v_new_version := v_existing.version + 1;

    update public.persona_perceptions
    set
      interpretation = btrim(p_interpretation),
      canon_status = 'draft',
      canonized_at = null,
      canon_assurance = null,
      version = v_new_version,
      updated_at = now()
    where perception_id = v_perception_id;

    insert into public.constellia_audit_log (
      target_type, target_id, action,
      actor_subject_id, actor_issuer, actor_persona_id,
      target_version, details
    ) values (
      'persona_perception',
      v_perception_id,
      case when v_was_canon then 'correct_canon' else 'update_draft' end,
      v_caller.subject_id, v_caller.issuer, v_caller.persona_id,
      v_new_version, jsonb_build_object('previous_version', v_existing.version)
    );
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'perception', public._serialize_persona_perception(v_perception_id, v_caller.persona_id)
  );
end;
$$;

create function public.runtime_set_my_perception_grant(
  p_perception_id uuid,
  p_grantee_persona_id text,
  p_grant boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_perception record;
  v_event record;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found or p_perception_id is null or p_grantee_persona_id is null or p_grant is null then
    return null;
  end if;

  if p_grantee_persona_id = v_caller.persona_id
    or not exists (select 1 from public.persona_identities where persona_id = p_grantee_persona_id) then
    return null;
  end if;

  select * into v_perception
  from public.persona_perceptions
  where perception_id = p_perception_id;

  if not found or v_perception.persona_id <> v_caller.persona_id then
    return null;
  end if;

  -- Owner must also currently have event access in this account.
  select * into v_event from public.read_visible_shared_event(v_perception.shared_event_id);
  if not found then
    return null;
  end if;

  if p_grant then
    insert into public.persona_perception_grants (perception_id, grantee_persona_id)
    values (p_perception_id, p_grantee_persona_id)
    on conflict (perception_id, grantee_persona_id) do nothing;
  else
    delete from public.persona_perception_grants
    where perception_id = p_perception_id
      and grantee_persona_id = p_grantee_persona_id;
  end if;

  insert into public.constellia_audit_log (
    target_type, target_id, action,
    actor_subject_id, actor_issuer, actor_persona_id,
    details
  ) values (
    'persona_perception_grant', p_perception_id,
    case when p_grant then 'share_grant' else 'revoke_grant' end,
    v_caller.subject_id, v_caller.issuer, v_caller.persona_id,
    jsonb_build_object('grantee_persona_id', p_grantee_persona_id)
  );

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'perception_id', p_perception_id,
    'grantee_persona_id', p_grantee_persona_id,
    'granted', p_grant
  );
end;
$$;

create function public.runtime_approve_shared_event(
  p_event_id uuid,
  p_expected_version integer,
  p_note text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_event record;
  v_required text[];
  v_approved text[];
  v_pending text[];
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found or p_event_id is null or p_expected_version is null then
    return null;
  end if;

  select e.* into v_event
  from public.shared_event_access a
  join public.shared_event_persona_grants g
    on g.shared_event_id = a.shared_event_id
    and g.persona_id = v_caller.persona_id
  join public.shared_events e
    on e.event_id = a.shared_event_id
  where a.shared_event_id = p_event_id
    and a.owner_subject_id = v_caller.subject_id
    and a.owner_issuer = v_caller.issuer
  for update of e;

  if not found then
    return null;
  end if;

  -- Only a persona listed in required_approvers may record its own approval.
  if not exists (
    select 1 from public.shared_event_required_approvers
    where shared_event_id = p_event_id
      and persona_id = v_caller.persona_id
  ) then
    return null;
  end if;

  if v_event.version <> p_expected_version then
    return jsonb_build_object(
      'status', 'version_conflict',
      'caller', to_jsonb(v_caller),
      'current_version', v_event.version
    );
  end if;

  if v_event.canon_status <> 'draft' then
    return jsonb_build_object(
      'status', 'already_canon',
      'caller', to_jsonb(v_caller),
      'event', public._serialize_shared_event(p_event_id, v_caller.persona_id)
    );
  end if;

  insert into public.shared_event_approvals (
    shared_event_id, persona_id, approved_version, assurance, approved_at, note
  ) values (
    p_event_id,
    v_caller.persona_id,
    p_expected_version,
    'persona_reported',
    now(),
    case when p_note is null then null else btrim(p_note) end
  )
  on conflict (shared_event_id, persona_id) do update set
    approved_version = excluded.approved_version,
    assurance = excluded.assurance,
    approved_at = excluded.approved_at,
    note = excluded.note;

  insert into public.constellia_audit_log (
    target_type, target_id, action,
    actor_subject_id, actor_issuer, actor_persona_id,
    assurance, target_version, details
  ) values (
    'shared_event', p_event_id, 'approve_version',
    v_caller.subject_id, v_caller.issuer, v_caller.persona_id,
    'persona_reported', p_expected_version,
    jsonb_build_object('note', case when p_note is null then null else btrim(p_note) end)
  );

  select coalesce(array_agg(persona_id order by persona_id), '{}'::text[])
  into v_required
  from public.shared_event_required_approvers
  where shared_event_id = p_event_id;

  select coalesce(array_agg(persona_id order by persona_id), '{}'::text[])
  into v_approved
  from public.shared_event_approvals
  where shared_event_id = p_event_id
    and approved_version = p_expected_version;

  select coalesce(array_agg(r order by r), '{}'::text[])
  into v_pending
  from unnest(v_required) as r
  where not (r = any(v_approved));

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'event', public._serialize_shared_event(p_event_id, v_caller.persona_id),
    'consensus', jsonb_build_object(
      'required_approvers', v_required,
      'approved_by', v_approved,
      'pending_approvers', v_pending,
      'ready_for_canon', cardinality(v_pending) = 0 and cardinality(v_required) > 0
    )
  );
end;
$$;

create function public.runtime_canonize_shared_event(
  p_event_id uuid,
  p_expected_version integer,
  p_confirmation text,
  p_note text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_event record;
  v_required text[];
  v_approved text[];
  v_pending text[];
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found or p_event_id is null or p_expected_version is null
    or p_confirmation is distinct from 'JADIKAN CANON' then
    return null;
  end if;

  select e.* into v_event
  from public.shared_event_access a
  join public.shared_event_persona_grants g
    on g.shared_event_id = a.shared_event_id
    and g.persona_id = v_caller.persona_id
  join public.shared_events e
    on e.event_id = a.shared_event_id
  where a.shared_event_id = p_event_id
    and a.owner_subject_id = v_caller.subject_id
    and a.owner_issuer = v_caller.issuer
  for update of e;

  if not found then
    return null;
  end if;

  if v_event.version <> p_expected_version then
    return jsonb_build_object(
      'status', 'version_conflict',
      'caller', to_jsonb(v_caller),
      'current_version', v_event.version
    );
  end if;

  if v_event.canon_status = 'canon' then
    return jsonb_build_object(
      'status', 'already_canon',
      'caller', to_jsonb(v_caller),
      'event', public._serialize_shared_event(p_event_id, v_caller.persona_id)
    );
  end if;

  select coalesce(array_agg(persona_id order by persona_id), '{}'::text[])
  into v_required
  from public.shared_event_required_approvers
  where shared_event_id = p_event_id;

  if cardinality(v_required) = 0 then
    return jsonb_build_object(
      'status', 'consensus_pending',
      'caller', to_jsonb(v_caller),
      'current_version', v_event.version,
      'required_approvers', '[]'::jsonb,
      'approved_by', '[]'::jsonb,
      'pending_approvers', '[]'::jsonb
    );
  end if;

  select coalesce(array_agg(persona_id order by persona_id), '{}'::text[])
  into v_approved
  from public.shared_event_approvals
  where shared_event_id = p_event_id
    and approved_version = p_expected_version;

  select coalesce(array_agg(r order by r), '{}'::text[])
  into v_pending
  from unnest(v_required) as r
  where not (r = any(v_approved));

  if cardinality(v_pending) > 0 then
    return jsonb_build_object(
      'status', 'consensus_pending',
      'caller', to_jsonb(v_caller),
      'current_version', v_event.version,
      'required_approvers', v_required,
      'approved_by', v_approved,
      'pending_approvers', v_pending
    );
  end if;

  update public.shared_events
  set
    canon_status = 'canon',
    canonized_at = now(),
    canon_assurance = 'persona_reported'
  where event_id = p_event_id;

  insert into public.constellia_audit_log (
    target_type, target_id, action,
    actor_subject_id, actor_issuer, actor_persona_id,
    assurance, target_version, details
  ) values (
    'shared_event', p_event_id, 'canonize',
    v_caller.subject_id, v_caller.issuer, v_caller.persona_id,
    'persona_reported', p_expected_version,
    jsonb_build_object(
      'required_approvers', v_required,
      'approved_by', v_approved,
      'note', case when p_note is null then null else btrim(p_note) end
    )
  );

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'event', public._serialize_shared_event(p_event_id, v_caller.persona_id)
  );
end;
$$;

create function public.runtime_canonize_my_perception(
  p_perception_id uuid,
  p_expected_version integer,
  p_confirmation text,
  p_note text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_perception record;
  v_event record;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found or p_perception_id is null or p_expected_version is null
    or p_confirmation is distinct from 'JADIKAN CANON' then
    return null;
  end if;

  select * into v_perception
  from public.persona_perceptions
  where perception_id = p_perception_id
  for update;

  if not found or v_perception.persona_id <> v_caller.persona_id then
    return null;
  end if;

  select * into v_event from public.read_visible_shared_event(v_perception.shared_event_id);
  if not found then
    return null;
  end if;

  if v_perception.version <> p_expected_version then
    return jsonb_build_object(
      'status', 'version_conflict',
      'caller', to_jsonb(v_caller),
      'current_version', v_perception.version
    );
  end if;

  if v_perception.canon_status = 'canon' then
    return jsonb_build_object(
      'status', 'already_canon',
      'caller', to_jsonb(v_caller),
      'perception', public._serialize_persona_perception(p_perception_id, v_caller.persona_id)
    );
  end if;

  update public.persona_perceptions
  set
    canon_status = 'canon',
    canonized_at = now(),
    canon_assurance = 'persona_reported'
  where perception_id = p_perception_id;

  insert into public.constellia_audit_log (
    target_type, target_id, action,
    actor_subject_id, actor_issuer, actor_persona_id,
    assurance, target_version, details
  ) values (
    'persona_perception', p_perception_id, 'canonize',
    v_caller.subject_id, v_caller.issuer, v_caller.persona_id,
    'persona_reported', p_expected_version,
    jsonb_build_object('note', case when p_note is null then null else btrim(p_note) end)
  );

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'perception', public._serialize_persona_perception(p_perception_id, v_caller.persona_id)
  );
end;
$$;

revoke all on function
  public._serialize_shared_event(uuid, text),
  public._serialize_persona_perception(uuid, text),
  public.runtime_list_shared_events(text, text, integer, integer),
  public.runtime_list_event_perceptions(uuid),
  public.runtime_create_shared_event(text, date, text, text[], text[], text[]),
  public.runtime_update_shared_event(uuid, integer, text, date, boolean, text, boolean, text[], text[], boolean),
  public.runtime_set_shared_event_grant(uuid, text, boolean),
  public.runtime_upsert_my_perception(uuid, text, integer, boolean),
  public.runtime_set_my_perception_grant(uuid, text, boolean),
  public.runtime_approve_shared_event(uuid, integer, text),
  public.runtime_canonize_shared_event(uuid, integer, text, text),
  public.runtime_canonize_my_perception(uuid, integer, text, text)
  from public, anon, authenticated, service_role;

grant execute on function
  public.runtime_list_shared_events(text, text, integer, integer),
  public.runtime_list_event_perceptions(uuid),
  public.runtime_create_shared_event(text, date, text, text[], text[], text[]),
  public.runtime_update_shared_event(uuid, integer, text, date, boolean, text, boolean, text[], text[], boolean),
  public.runtime_set_shared_event_grant(uuid, text, boolean),
  public.runtime_upsert_my_perception(uuid, text, integer, boolean),
  public.runtime_set_my_perception_grant(uuid, text, boolean),
  public.runtime_approve_shared_event(uuid, integer, text),
  public.runtime_canonize_shared_event(uuid, integer, text, text),
  public.runtime_canonize_my_perception(uuid, integer, text, text)
  to authenticated;

commit;
