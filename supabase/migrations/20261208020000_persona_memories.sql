-- Step 5.2 (Opsi 4A): first-class per-persona private autobiographical memory
-- space (public.persona_memories) adopting Memory Contract v2 with exact
-- (owner_issuer, owner_subject_id, persona_id) isolation and optional
-- shared_event_id linking. No base-table grants; all access runs through
-- narrow SECURITY DEFINER RPCs anchored to public.runtime_persona_caller().

begin;

create table public.persona_memories (
  memory_id uuid primary key default gen_random_uuid(),
  legacy_source_id uuid unique,
  owner_issuer text not null check (
    char_length(owner_issuer) between 1 and 2048
    and owner_issuer = btrim(owner_issuer)
    and owner_issuer !~ '[[:space:]]'
  ),
  owner_subject_id uuid not null,
  persona_id text not null references public.persona_identities(persona_id)
    on update restrict on delete restrict,
  memory_key text not null check (
    char_length(memory_key) between 1 and 160
    and memory_key = btrim(memory_key)
    and memory_key !~ '^[[:space:]]*$'
  ),
  shared_event_id uuid references public.shared_events(event_id)
    on update restrict on delete restrict,
  title text not null check (
    char_length(title) between 1 and 200
    and title = btrim(title)
    and title !~ '^[[:space:]]*$'
  ),
  memory_text text not null check (
    char_length(memory_text) between 1 and 20000
    and memory_text = btrim(memory_text)
    and memory_text !~ '^[[:space:]]*$'
  ),
  period text check (
    period is null or (
      char_length(period) between 1 and 160
      and period = btrim(period)
      and period !~ '^[[:space:]]*$'
    )
  ),
  school_year text check (
    school_year is null or (
      char_length(school_year) between 1 and 40
      and school_year = btrim(school_year)
      and school_year !~ '^[[:space:]]*$'
    )
  ),
  event_year smallint check (
    event_year is null or event_year between 1 and 9999
  ),
  category text not null default 'slice_of_life' check (
    char_length(category) between 1 and 120
    and category = btrim(category)
    and category !~ '^[[:space:]]*$'
  ),
  people text[] not null default '{}' check (
    cardinality(people) = 0 or (
      array_ndims(people) = 1
      and array_lower(people, 1) = 1
      and cardinality(people) <= 50
      and array_position(people, null) is null
      and array_position(people, '') is null
    )
  ),
  tags text[] not null default '{}' check (
    cardinality(tags) = 0 or (
      array_ndims(tags) = 1
      and array_lower(tags, 1) = 1
      and cardinality(tags) <= 50
      and array_position(tags, null) is null
      and array_position(tags, '') is null
    )
  ),
  emotion text check (
    emotion is null or (
      char_length(emotion) between 1 and 120
      and emotion = btrim(emotion)
      and emotion !~ '^[[:space:]]*$'
    )
  ),
  clarity text not null default 'clear' check (
    char_length(clarity) between 1 and 120
    and clarity = btrim(clarity)
    and clarity !~ '^[[:space:]]*$'
  ),
  origin text not null default 'original_fiction' check (
    char_length(origin) between 1 and 120
    and origin = btrim(origin)
    and origin !~ '^[[:space:]]*$'
  ),
  canon_status text not null default 'draft' check (
    canon_status in ('draft', 'canon', 'archived', 'au')
  ),
  importance smallint not null default 3 check (
    importance between 1 and 5
  ),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint persona_memories_owner_persona_key_unique
    unique (owner_issuer, owner_subject_id, persona_id, memory_key),
  constraint persona_memories_semantics_check check (
    not (details ?| array[
      'factual_core',
      'continuity_mode',
      'temporal_precision',
      'uncertain_fields',
      'occurred_on',
      'temporal_note'
    ])
    or coalesce(
      public.charmaine_memory_semantics_valid(
        details,
        event_year,
        period,
        school_year
      ),
      false
    )
  )
);

comment on table public.persona_memories is
  'Private autobiographical memories per (owner_issuer, owner_subject_id, persona_id) under Memory Contract v2. Never implicitly shared across personas, even when linked via shared_event_id.';

create index persona_memories_owner_persona_created_idx
  on public.persona_memories (owner_issuer, owner_subject_id, persona_id, created_at desc);

create index persona_memories_shared_event_idx
  on public.persona_memories (shared_event_id)
  where shared_event_id is not null;

create unique index persona_memories_owner_idempotency_key_uidx
  on public.persona_memories (
    owner_issuer,
    owner_subject_id,
    persona_id,
    ((details ->> 'idempotency_key'))
  )
  where nullif(details ->> 'idempotency_key', '') is not null;

create function public.guard_persona_memory_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.memory_id is distinct from old.memory_id
    or new.legacy_source_id is distinct from old.legacy_source_id
    or new.owner_issuer is distinct from old.owner_issuer
    or new.owner_subject_id is distinct from old.owner_subject_id
    or new.persona_id is distinct from old.persona_id
    or new.memory_key is distinct from old.memory_key
  then
    raise exception 'Persona memory identity, source provenance, and account/persona ownership are immutable'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger persona_memories_identity_guard
before update on public.persona_memories
for each row execute function public.guard_persona_memory_identity();

alter table public.persona_memories enable row level security;
alter table public.persona_memories force row level security;

revoke all on table public.persona_memories
  from public, anon, authenticated, service_role;
revoke all on function public.guard_persona_memory_identity()
  from public, anon, authenticated, service_role;

create function public._serialize_persona_memory(p_row public.persona_memories)
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'memory_key', p_row.memory_key,
    'owner_persona_id', p_row.persona_id,
    'shared_event_id', p_row.shared_event_id,
    'title', p_row.title,
    'memory_text', p_row.memory_text,
    'period', p_row.period,
    'school_year', p_row.school_year,
    'event_year', p_row.event_year,
    'category', p_row.category,
    'people', p_row.people,
    'tags', p_row.tags,
    'emotion', p_row.emotion,
    'clarity', p_row.clarity,
    'origin', p_row.origin,
    'canon_status', p_row.canon_status,
    'importance', p_row.importance,
    'details', p_row.details,
    'created_at', p_row.created_at,
    'updated_at', p_row.updated_at
  );
$$;

revoke all on function public._serialize_persona_memory(public.persona_memories)
  from public, anon, authenticated, service_role;

create function public.runtime_search_my_memories(
  p_query text,
  p_canon_status text default null,
  p_memory_type text default null,
  p_shared_event_id uuid default null,
  p_limit integer default 5
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_q text;
  v_pattern text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 5), 10));
  v_memories jsonb;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found or p_query is null then
    return null;
  end if;

  v_q := btrim(p_query);
  if char_length(v_q) not between 2 and 100 then
    return null;
  end if;
  if p_canon_status is not null and p_canon_status not in ('draft', 'canon') then
    return null;
  end if;
  if p_memory_type is not null and p_memory_type not in ('event', 'fact', 'plan', 'state') then
    return null;
  end if;

  v_pattern := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  select coalesce(jsonb_agg(public._serialize_persona_memory(sub.m)), '[]'::jsonb)
  into v_memories
  from (
    select m
    from public.persona_memories m
    where m.owner_issuer = v_caller.issuer
      and m.owner_subject_id = v_caller.subject_id
      and m.persona_id = v_caller.persona_id
      and (p_canon_status is null or m.canon_status = p_canon_status)
      and (p_memory_type is null or m.details ->> 'memory_type' = p_memory_type)
      and (p_shared_event_id is null or m.shared_event_id = p_shared_event_id)
      and (m.title ilike v_pattern escape '\' or m.memory_text ilike v_pattern escape '\')
    order by m.created_at desc, m.memory_key asc
    limit v_limit
  ) sub;

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'count', jsonb_array_length(v_memories),
    'memories', v_memories
  );
end;
$$;

create function public.runtime_list_my_memories(
  p_school_year text default null,
  p_period text default null,
  p_event_year integer default null,
  p_category text default null,
  p_canon_status text default null,
  p_memory_type text default null,
  p_shared_event_id uuid default null,
  p_limit integer default 10,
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
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 20));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_total integer;
  v_memories jsonb;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found then
    return null;
  end if;

  if p_canon_status is not null and p_canon_status not in ('draft', 'canon') then
    return null;
  end if;
  if p_memory_type is not null and p_memory_type not in ('event', 'fact', 'plan', 'state') then
    return null;
  end if;

  select count(*)::integer
  into v_total
  from public.persona_memories m
  where m.owner_issuer = v_caller.issuer
    and m.owner_subject_id = v_caller.subject_id
    and m.persona_id = v_caller.persona_id
    and (p_school_year is null or m.school_year = p_school_year)
    and (p_period is null or m.period = p_period)
    and (p_event_year is null or m.event_year = p_event_year)
    and (p_category is null or m.category = p_category)
    and (p_canon_status is null or m.canon_status = p_canon_status)
    and (p_memory_type is null or m.details ->> 'memory_type' = p_memory_type)
    and (p_shared_event_id is null or m.shared_event_id = p_shared_event_id);

  select coalesce(jsonb_agg(public._serialize_persona_memory(sub.m)), '[]'::jsonb)
  into v_memories
  from (
    select m
    from public.persona_memories m
    where m.owner_issuer = v_caller.issuer
      and m.owner_subject_id = v_caller.subject_id
      and m.persona_id = v_caller.persona_id
      and (p_school_year is null or m.school_year = p_school_year)
      and (p_period is null or m.period = p_period)
      and (p_event_year is null or m.event_year = p_event_year)
      and (p_category is null or m.category = p_category)
      and (p_canon_status is null or m.canon_status = p_canon_status)
      and (p_memory_type is null or m.details ->> 'memory_type' = p_memory_type)
      and (p_shared_event_id is null or m.shared_event_id = p_shared_event_id)
    order by m.memory_key asc
    limit v_limit offset v_offset
  ) sub;

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'count', jsonb_array_length(v_memories),
    'total', v_total,
    'offset', v_offset,
    'memories', v_memories
  );
end;
$$;

create function public.runtime_create_my_memory(
  p_memory_key text,
  p_title text,
  p_memory_text text,
  p_period text default null,
  p_school_year text default null,
  p_event_year integer default null,
  p_category text default 'slice_of_life',
  p_people text[] default '{}',
  p_tags text[] default '{}',
  p_emotion text default null,
  p_clarity text default 'clear',
  p_origin text default 'original_fiction',
  p_importance integer default 3,
  p_shared_event_id uuid default null,
  p_details jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_existing public.persona_memories%rowtype;
  v_inserted public.persona_memories%rowtype;
  v_idempotency_key text;
  v_request_hash text;
  v_event_year smallint;
  v_importance smallint;
  v_people text[];
  v_tags text[];
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found then
    return null;
  end if;

  if p_memory_key is null or btrim(p_memory_key) = '' or char_length(btrim(p_memory_key)) > 160
    or p_title is null or btrim(p_title) = '' or char_length(btrim(p_title)) > 200
    or p_memory_text is null or btrim(p_memory_text) = '' or char_length(btrim(p_memory_text)) > 20000
    or p_details is null or jsonb_typeof(p_details) <> 'object'
    or char_length(p_details::text) > 18000
  then
    return null;
  end if;

  v_idempotency_key := nullif(p_details ->> 'idempotency_key', '');
  v_request_hash := nullif(p_details ->> 'request_hash', '');
  if v_idempotency_key is null or v_request_hash is null then
    return null;
  end if;

  select m.*
  into v_existing
  from public.persona_memories m
  where m.owner_issuer = v_caller.issuer
    and m.owner_subject_id = v_caller.subject_id
    and m.persona_id = v_caller.persona_id
    and m.details ->> 'idempotency_key' = v_idempotency_key;

  if found then
    if v_existing.details ->> 'request_hash' = v_request_hash then
      return jsonb_build_object(
        'status', 'ok',
        'caller', to_jsonb(v_caller),
        'replayed', true,
        'memory', jsonb_build_object(
          'memory_key', v_existing.memory_key,
          'owner_persona_id', v_existing.persona_id,
          'shared_event_id', v_existing.shared_event_id,
          'title', v_existing.title,
          'canon_status', v_existing.canon_status,
          'created_at', v_existing.created_at
        )
      );
    end if;
    return jsonb_build_object(
      'status', 'idempotency_conflict',
      'caller', to_jsonb(v_caller)
    );
  end if;

  if p_shared_event_id is not null then
    if not exists (
      select 1 from public.read_visible_shared_event(p_shared_event_id)
    ) then
      return jsonb_build_object(
        'status', 'shared_event_denied',
        'caller', to_jsonb(v_caller)
      );
    end if;
  end if;

  if p_event_year is not null then
    if p_event_year not between 1 and 9999 then
      return null;
    end if;
    v_event_year := p_event_year::smallint;
  end if;

  if coalesce(p_importance, 3) not between 1 and 5 then
    return null;
  end if;
  v_importance := coalesce(p_importance, 3)::smallint;

  if coalesce(p_details ->> 'memory_type', 'event') not in ('event', 'fact', 'state')
    or p_details ->> 'expected_at' is not null
    or public.charmaine_memory_semantics_valid(
      p_details,
      v_event_year,
      case when p_period is null then null else nullif(btrim(p_period), '') end,
      case when p_school_year is null then null else nullif(btrim(p_school_year), '') end
    ) is not true
  then
    return null;
  end if;

  v_people := coalesce(
    array(select btrim(x) from unnest(coalesce(p_people, '{}'::text[])) as x),
    '{}'::text[]
  );
  v_tags := coalesce(
    array(select btrim(x) from unnest(coalesce(p_tags, '{}'::text[])) as x),
    '{}'::text[]
  );

  begin
    insert into public.persona_memories (
      owner_issuer,
      owner_subject_id,
      persona_id,
      memory_key,
      shared_event_id,
      title,
      memory_text,
      period,
      school_year,
      event_year,
      category,
      people,
      tags,
      emotion,
      clarity,
      origin,
      canon_status,
      importance,
      details
    ) values (
      v_caller.issuer,
      v_caller.subject_id,
      v_caller.persona_id,
      btrim(p_memory_key),
      p_shared_event_id,
      btrim(p_title),
      btrim(p_memory_text),
      case when p_period is null then null else nullif(btrim(p_period), '') end,
      case when p_school_year is null then null else nullif(btrim(p_school_year), '') end,
      v_event_year,
      btrim(coalesce(p_category, 'slice_of_life')),
      v_people,
      v_tags,
      case when p_emotion is null then null else nullif(btrim(p_emotion), '') end,
      btrim(coalesce(p_clarity, 'clear')),
      btrim(coalesce(p_origin, 'original_fiction')),
      'draft',
      v_importance,
      p_details
    )
    returning * into v_inserted;
  exception when unique_violation then
    select m.*
    into v_existing
    from public.persona_memories m
    where m.owner_issuer = v_caller.issuer
      and m.owner_subject_id = v_caller.subject_id
      and m.persona_id = v_caller.persona_id
      and m.details ->> 'idempotency_key' = v_idempotency_key;

    if found and v_existing.details ->> 'request_hash' = v_request_hash then
      return jsonb_build_object(
        'status', 'ok',
        'caller', to_jsonb(v_caller),
        'replayed', true,
        'memory', jsonb_build_object(
          'memory_key', v_existing.memory_key,
          'owner_persona_id', v_existing.persona_id,
          'shared_event_id', v_existing.shared_event_id,
          'title', v_existing.title,
          'canon_status', v_existing.canon_status,
          'created_at', v_existing.created_at
        )
      );
    end if;
    return jsonb_build_object(
      'status', 'idempotency_conflict',
      'caller', to_jsonb(v_caller)
    );
  end;

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'replayed', false,
    'memory', jsonb_build_object(
      'memory_key', v_inserted.memory_key,
      'owner_persona_id', v_inserted.persona_id,
      'shared_event_id', v_inserted.shared_event_id,
      'title', v_inserted.title,
      'canon_status', v_inserted.canon_status,
      'created_at', v_inserted.created_at
    )
  );
end;
$$;

create function public.runtime_promote_my_memory(
  p_memory_key text,
  p_expected_title text,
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
  v_row public.persona_memories%rowtype;
  v_canonization jsonb;
  v_details jsonb;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found then
    return null;
  end if;

  if p_memory_key is null
    or btrim(p_memory_key) = ''
    or p_memory_key <> btrim(p_memory_key)
    or char_length(p_memory_key) > 160
    or p_expected_title is null
    or btrim(p_expected_title) = ''
    or p_expected_title <> btrim(p_expected_title)
    or char_length(p_expected_title) > 200
    or p_confirmation is distinct from 'JADIKAN CANON'
    or (
      p_note is not null
      and (
        p_note <> btrim(p_note)
        or char_length(p_note) not between 1 and 1000
      )
    )
  then
    return null;
  end if;

  select m.*
  into v_row
  from public.persona_memories m
  where m.owner_issuer = v_caller.issuer
    and m.owner_subject_id = v_caller.subject_id
    and m.persona_id = v_caller.persona_id
    and m.memory_key = p_memory_key
    and m.title = p_expected_title
    and m.canon_status in ('draft', 'canon')
  for update;

  if not found then
    return null;
  end if;

  if v_row.canon_status = 'canon' then
    return jsonb_build_object(
      'status', 'ok',
      'caller', to_jsonb(v_caller),
      'promoted', false,
      'already_canon', true,
      'memory', jsonb_build_object(
        'memory_key', v_row.memory_key,
        'owner_persona_id', v_row.persona_id,
        'shared_event_id', v_row.shared_event_id,
        'title', v_row.title,
        'canon_status', v_row.canon_status
      )
    );
  end if;

  if coalesce(v_row.details ->> 'memory_type', 'event')
      not in ('event', 'fact', 'state')
    or v_row.details ->> 'expected_at' is not null
    or public.charmaine_memory_semantics_valid(
      v_row.details,
      v_row.event_year,
      v_row.period,
      v_row.school_year
    ) is not true
  then
    return null;
  end if;

  v_canonization := case
    when jsonb_typeof(v_row.details -> 'canonization') = 'object'
      then v_row.details -> 'canonization'
    else '{}'::jsonb
  end;
  v_canonization := jsonb_set(
    v_canonization - 'occurred_at',
    '{canonized_at}',
    to_jsonb(clock_timestamp()),
    true
  );
  if p_note is not null then
    v_canonization := jsonb_set(
      v_canonization,
      '{note}',
      to_jsonb(p_note),
      true
    );
  end if;
  v_details := jsonb_set(
    v_row.details,
    '{canonization}',
    v_canonization,
    true
  );

  update public.persona_memories m
  set
    canon_status = 'canon',
    details = v_details,
    updated_at = now()
  where m.memory_id = v_row.memory_id
    and m.owner_issuer = v_caller.issuer
    and m.owner_subject_id = v_caller.subject_id
    and m.persona_id = v_caller.persona_id
    and m.canon_status = 'draft'
  returning * into v_row;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'promoted', true,
    'already_canon', false,
    'memory', jsonb_build_object(
      'memory_key', v_row.memory_key,
      'owner_persona_id', v_row.persona_id,
      'shared_event_id', v_row.shared_event_id,
      'title', v_row.title,
      'canon_status', v_row.canon_status
    )
  );
end;
$$;

create function public.runtime_correct_my_memory(
  p_memory_key text,
  p_expected_title text,
  p_confirmation text,
  p_changes jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_changes jsonb := coalesce(p_changes, '{}'::jsonb);
  v_details_patch jsonb := '{}'::jsonb;
  v_details jsonb;
  v_memory_type text;
  v_event_year smallint;
  v_importance smallint;
  v_shared_event_id uuid;
  v_new_period text;
  v_new_school_year text;
  v_new_event_year smallint;
  v_row public.persona_memories%rowtype;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found then
    return null;
  end if;

  if p_memory_key is null or btrim(p_memory_key) = '' or char_length(p_memory_key) > 160
    or p_expected_title is null or btrim(p_expected_title) = '' or char_length(p_expected_title) > 200
    or p_confirmation is distinct from 'KOREKSI MEMORI'
    or jsonb_typeof(v_changes) <> 'object'
    or v_changes = '{}'::jsonb
  then
    return null;
  end if;

  if exists (
    select 1
    from jsonb_object_keys(v_changes) as entry(key)
    where entry.key not in (
      'title',
      'memory_text',
      'period',
      'school_year',
      'event_year',
      'category',
      'people',
      'tags',
      'emotion',
      'clarity',
      'importance',
      'memory_type',
      'occurred_at',
      'shared_event_id',
      'details_patch'
    )
  ) then
    return null;
  end if;

  if v_changes ? 'title' and (
    jsonb_typeof(v_changes -> 'title') <> 'string'
    or char_length(btrim(v_changes ->> 'title')) not between 1 and 200
  ) then
    return null;
  end if;

  if v_changes ? 'memory_text' and (
    jsonb_typeof(v_changes -> 'memory_text') <> 'string'
    or char_length(btrim(v_changes ->> 'memory_text')) not between 1 and 20000
  ) then
    return null;
  end if;

  if v_changes ? 'category' and (
    jsonb_typeof(v_changes -> 'category') <> 'string'
    or char_length(btrim(v_changes ->> 'category')) not between 1 and 120
  ) then
    return null;
  end if;

  if v_changes ? 'clarity' and (
    jsonb_typeof(v_changes -> 'clarity') <> 'string'
    or char_length(btrim(v_changes ->> 'clarity')) not between 1 and 120
  ) then
    return null;
  end if;

  if v_changes ? 'period' and not (
    jsonb_typeof(v_changes -> 'period') = 'null'
    or (
      jsonb_typeof(v_changes -> 'period') = 'string'
      and char_length(btrim(v_changes ->> 'period')) between 1 and 160
    )
  ) then
    return null;
  end if;

  if v_changes ? 'school_year' and not (
    jsonb_typeof(v_changes -> 'school_year') = 'null'
    or (
      jsonb_typeof(v_changes -> 'school_year') = 'string'
      and char_length(btrim(v_changes ->> 'school_year')) between 1 and 40
    )
  ) then
    return null;
  end if;

  if v_changes ? 'emotion' and not (
    jsonb_typeof(v_changes -> 'emotion') = 'null'
    or (
      jsonb_typeof(v_changes -> 'emotion') = 'string'
      and char_length(btrim(v_changes ->> 'emotion')) between 1 and 120
    )
  ) then
    return null;
  end if;

  if v_changes ? 'event_year' then
    if jsonb_typeof(v_changes -> 'event_year') = 'null' then
      v_event_year := null;
    elsif jsonb_typeof(v_changes -> 'event_year') = 'number'
      and (v_changes ->> 'event_year') ~ '^[0-9]+$'
    then
      begin
        v_event_year := (v_changes ->> 'event_year')::smallint;
      exception when invalid_text_representation or numeric_value_out_of_range then
        return null;
      end;
      if v_event_year not between 1 and 9999 then
        return null;
      end if;
    else
      return null;
    end if;
  end if;

  if v_changes ? 'importance' then
    if jsonb_typeof(v_changes -> 'importance') <> 'number'
      or (v_changes ->> 'importance') !~ '^[0-9]+$'
    then
      return null;
    end if;
    begin
      v_importance := (v_changes ->> 'importance')::smallint;
    exception when invalid_text_representation or numeric_value_out_of_range then
      return null;
    end;
    if v_importance not between 1 and 5 then
      return null;
    end if;
  end if;

  if v_changes ? 'people' and (
    jsonb_typeof(v_changes -> 'people') <> 'array'
    or jsonb_array_length(v_changes -> 'people') > 50
    or exists (
      select 1
      from jsonb_array_elements(v_changes -> 'people') as person(value)
      where jsonb_typeof(person.value) <> 'string'
        or char_length(btrim(person.value #>> '{}')) not between 1 and 120
    )
  ) then
    return null;
  end if;

  if v_changes ? 'tags' and (
    jsonb_typeof(v_changes -> 'tags') <> 'array'
    or jsonb_array_length(v_changes -> 'tags') > 50
    or exists (
      select 1
      from jsonb_array_elements(v_changes -> 'tags') as tag(value)
      where jsonb_typeof(tag.value) <> 'string'
        or char_length(btrim(tag.value #>> '{}')) not between 1 and 120
    )
  ) then
    return null;
  end if;

  if v_changes ? 'shared_event_id' then
    if jsonb_typeof(v_changes -> 'shared_event_id') = 'null' then
      v_shared_event_id := null;
    elsif jsonb_typeof(v_changes -> 'shared_event_id') = 'string' then
      begin
        v_shared_event_id := (v_changes ->> 'shared_event_id')::uuid;
      exception when invalid_text_representation then
        return null;
      end;
      if not exists (
        select 1 from public.read_visible_shared_event(v_shared_event_id)
      ) then
        return jsonb_build_object(
          'status', 'shared_event_denied',
          'caller', to_jsonb(v_caller)
        );
      end if;
    else
      return null;
    end if;
  end if;

  if v_changes ? 'details_patch' then
    if jsonb_typeof(v_changes -> 'details_patch') <> 'object'
      or (v_changes -> 'details_patch') = '{}'::jsonb
    then
      return null;
    end if;
    v_details_patch := v_changes -> 'details_patch';
    if v_details_patch ?| array[
      'memory_type',
      'expected_at',
      'occurred_at',
      'idempotency_key',
      'request_hash',
      'canonization',
      'correction',
      'corrections',
      'correction_history',
      'corrected_at',
      'last_correction'
    ] then
      return null;
    end if;
    if char_length(v_details_patch::text) > 10000 then
      return null;
    end if;
  end if;

  if v_changes ? 'memory_type'
    and jsonb_typeof(v_changes -> 'memory_type') <> 'string'
  then
    return null;
  end if;

  if v_changes ? 'occurred_at' then
    if jsonb_typeof(v_changes -> 'occurred_at') not in ('string', 'null') then
      return null;
    end if;
    if jsonb_typeof(v_changes -> 'occurred_at') = 'string' then
      if (v_changes ->> 'occurred_at') !~
        '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
      then
        return null;
      end if;
      begin
        perform (v_changes ->> 'occurred_at')::timestamptz;
      exception when invalid_datetime_format or datetime_field_overflow then
        return null;
      end;
    end if;
  end if;

  select m.*
  into v_row
  from public.persona_memories m
  where m.owner_issuer = v_caller.issuer
    and m.owner_subject_id = v_caller.subject_id
    and m.persona_id = v_caller.persona_id
    and m.memory_key = p_memory_key
    and m.title = p_expected_title
    and m.canon_status in ('draft', 'canon')
  for update;

  if not found then
    return null;
  end if;

  v_memory_type := coalesce(
    v_changes ->> 'memory_type',
    v_row.details ->> 'memory_type',
    'event'
  );
  if v_memory_type not in ('event', 'fact', 'state') then
    return null;
  end if;

  v_details := (coalesce(v_row.details, '{}'::jsonb)
    - 'canonization'
    - 'expected_at') || v_details_patch;
  v_details := jsonb_set(
    v_details,
    '{memory_type}',
    to_jsonb(v_memory_type),
    true
  );

  if v_changes ? 'occurred_at' then
    v_details := jsonb_set(
      v_details,
      '{occurred_at}',
      v_changes -> 'occurred_at',
      true
    );
  end if;

  v_details := jsonb_set(
    v_details,
    '{corrected_at}',
    to_jsonb(clock_timestamp()),
    true
  );

  if char_length(v_details::text) > 20000 then
    return null;
  end if;

  v_new_period := case
    when v_changes ? 'period' then nullif(btrim(v_changes ->> 'period'), '')
    else v_row.period
  end;
  v_new_school_year := case
    when v_changes ? 'school_year' then nullif(btrim(v_changes ->> 'school_year'), '')
    else v_row.school_year
  end;
  v_new_event_year := case
    when v_changes ? 'event_year' then v_event_year
    else v_row.event_year
  end;

  if (v_details ?| array[
      'factual_core',
      'continuity_mode',
      'temporal_precision',
      'uncertain_fields',
      'occurred_on',
      'temporal_note'
    ])
    and public.charmaine_memory_semantics_valid(
      v_details,
      v_new_event_year,
      v_new_period,
      v_new_school_year
    ) is not true
  then
    return null;
  end if;

  update public.persona_memories m
  set
    title = case
      when v_changes ? 'title' then btrim(v_changes ->> 'title')
      else m.title
    end,
    memory_text = case
      when v_changes ? 'memory_text' then btrim(v_changes ->> 'memory_text')
      else m.memory_text
    end,
    period = v_new_period,
    school_year = v_new_school_year,
    event_year = v_new_event_year,
    category = case
      when v_changes ? 'category' then btrim(v_changes ->> 'category')
      else m.category
    end,
    people = case
      when v_changes ? 'people' then array(
        select btrim(person.value)
        from jsonb_array_elements_text(v_changes -> 'people') as person(value)
      )
      else m.people
    end,
    tags = case
      when v_changes ? 'tags' then array(
        select btrim(tag.value)
        from jsonb_array_elements_text(v_changes -> 'tags') as tag(value)
      )
      else m.tags
    end,
    emotion = case
      when v_changes ? 'emotion' then nullif(btrim(v_changes ->> 'emotion'), '')
      else m.emotion
    end,
    clarity = case
      when v_changes ? 'clarity' then btrim(v_changes ->> 'clarity')
      else m.clarity
    end,
    importance = case
      when v_changes ? 'importance' then v_importance
      else m.importance
    end,
    shared_event_id = case
      when v_changes ? 'shared_event_id' then v_shared_event_id
      else m.shared_event_id
    end,
    details = v_details,
    canon_status = 'draft',
    updated_at = now()
  where m.memory_id = v_row.memory_id
    and m.owner_issuer = v_caller.issuer
    and m.owner_subject_id = v_caller.subject_id
    and m.persona_id = v_caller.persona_id
  returning * into v_row;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'memory', jsonb_build_object(
      'memory_key', v_row.memory_key,
      'owner_persona_id', v_row.persona_id,
      'shared_event_id', v_row.shared_event_id,
      'title', v_row.title,
      'canon_status', v_row.canon_status
    )
  );
end;
$$;

create function public.runtime_delete_my_memory(
  p_memory_key text,
  p_expected_title text,
  p_confirmation text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_caller record;
  v_deleted public.persona_memories%rowtype;
begin
  select * into v_caller from public.runtime_persona_caller();
  if not found then
    return null;
  end if;

  if p_memory_key is null or btrim(p_memory_key) = '' or char_length(p_memory_key) > 160
    or p_expected_title is null or btrim(p_expected_title) = '' or char_length(p_expected_title) > 200
    or p_confirmation is distinct from 'HAPUS PERMANEN'
  then
    return null;
  end if;

  delete from public.persona_memories m
  where m.owner_issuer = v_caller.issuer
    and m.owner_subject_id = v_caller.subject_id
    and m.persona_id = v_caller.persona_id
    and m.memory_key = p_memory_key
    and m.title = p_expected_title
  returning * into v_deleted;

  if not found then
    return jsonb_build_object(
      'status', 'ok',
      'caller', to_jsonb(v_caller),
      'deleted', false,
      'already_absent', true
    );
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'caller', to_jsonb(v_caller),
    'deleted', true,
    'already_absent', false,
    'memory', jsonb_build_object(
      'memory_key', v_deleted.memory_key,
      'owner_persona_id', v_deleted.persona_id,
      'title', v_deleted.title,
      'canon_status', v_deleted.canon_status
    )
  );
end;
$$;

revoke all on function
  public.runtime_search_my_memories(text, text, text, uuid, integer),
  public.runtime_list_my_memories(text, text, integer, text, text, text, uuid, integer, integer),
  public.runtime_create_my_memory(text, text, text, text, text, integer, text, text[], text[], text, text, text, integer, uuid, jsonb),
  public.runtime_promote_my_memory(text, text, text, text),
  public.runtime_correct_my_memory(text, text, text, jsonb),
  public.runtime_delete_my_memory(text, text, text)
  from public, anon, authenticated, service_role;

grant execute on function
  public.runtime_search_my_memories(text, text, text, uuid, integer),
  public.runtime_list_my_memories(text, text, integer, text, text, text, uuid, integer, integer),
  public.runtime_create_my_memory(text, text, text, text, text, integer, text, text[], text[], text, text, text, integer, uuid, jsonb),
  public.runtime_promote_my_memory(text, text, text, text),
  public.runtime_correct_my_memory(text, text, text, jsonb),
  public.runtime_delete_my_memory(text, text, text)
  to authenticated;

commit;
