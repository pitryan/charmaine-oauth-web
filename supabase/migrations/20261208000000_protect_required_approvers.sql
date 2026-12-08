-- Step 8.1: prevent unilateral removal of other required_approvers.
begin;

create or replace function public.runtime_update_shared_event(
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
  v_old_required text[];
  v_required text[];
  v_blocked text[];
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

    select coalesce(array_agg(persona_id order by persona_id), '{}'::text[])
    into v_old_required
    from public.shared_event_required_approvers
    where shared_event_id = p_event_id;

    -- A persona may add approvers or opt itself out (leaving >= 1),
    -- but must never unilaterally remove another required approver.
    select coalesce(array_agg(old_pid order by old_pid), '{}'::text[])
    into v_blocked
    from unnest(v_old_required) as old_pid
    where not (old_pid = any(v_required))
      and old_pid <> v_caller.persona_id;

    if cardinality(v_blocked) > 0 then
      return jsonb_build_object(
        'status', 'required_approver_removal_denied',
        'caller', to_jsonb(v_caller),
        'blocked_personas', v_blocked
      );
    end if;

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

commit;
