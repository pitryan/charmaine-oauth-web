-- Step 5.4: Production Read-Only Preflight Inventory
--
-- Purpose:
--   Collect read-only operational facts from the production Supabase database
--   (qagkpcxikmpsgisqkqsy) before Stage 6 review and before applying any schema
--   migration or enabling Step 5.1 legacy default-deny guards.
--
-- Safety guarantees:
--   - Wrapped in BEGIN TRANSACTION READ ONLY ... ROLLBACK.
--   - Performs SELECT queries only; never inserts, updates, deletes, or alters.
--   - Never prints OAuth client secrets, tokens, or memory narrative text.

begin transaction read only;

-- 1. Baseline functions in public schema (safe even when supabase_migrations.schema_migrations does not exist)
select proname as baseline_function
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and proname in (
    'charmaine_memory_semantics_valid',
    'promote_charmaine_memory',
    'correct_charmaine_memory',
    'delete_charmaine_memory'
  )
order by proname asc;

-- 1b. Check whether supabase_migrations.schema_migrations exists in this project
select to_regclass('supabase_migrations.schema_migrations') is not null as has_schema_migrations_table;

-- 2. Registered OAuth clients in Supabase Auth (metadata only; no secrets)
--    Use these client IDs to verify every legitimate Syzeline / ChatGPT client
--    that must be bound to surface_id = 'chatgpt' BEFORE Step 5.1 guard rollout.
select
  id as client_id,
  client_name,
  client_type,
  registration_type,
  redirect_uris,
  grant_types,
  created_at,
  updated_at
from auth.oauth_clients
where deleted_at is null
order by created_at asc;

-- 3. Legacy charmaine_memories baseline summary (counts only; no narrative text)
select
  count(*) as total_rows,
  count(distinct owner_id) as distinct_owners,
  count(*) filter (where perspective = 'charmaine') as charmaine_perspective_rows,
  count(*) filter (where perspective <> 'charmaine') as other_perspective_rows,
  count(*) filter (where canon_status = 'canon') as canon_rows,
  count(*) filter (where canon_status = 'draft') as draft_rows,
  count(*) filter (where canon_status = 'archived') as archived_rows,
  count(*) filter (where canon_status = 'au') as au_rows
from public.charmaine_memories;

-- 4. Distribution by perspective and canon_status
select
  perspective,
  canon_status,
  count(*) as row_count
from public.charmaine_memories
group by perspective, canon_status
order by perspective, canon_status;

-- 5. Pre-migration compatibility audit against public.persona_memories constraints
--    Any non-zero count here must be reviewed before Stage 6 / Phase 3 migration.
select
  count(*) filter (
    where memory_key <> btrim(memory_key)
       or char_length(memory_key) not between 1 and 160
  ) as invalid_memory_key_rows,
  count(*) filter (
    where title <> btrim(title)
       or char_length(title) not between 1 and 200
  ) as invalid_title_rows,
  count(*) filter (
    where memory_text <> btrim(memory_text)
       or char_length(memory_text) not between 1 and 20000
  ) as invalid_memory_text_rows,
  count(*) filter (
    where period is not null
      and (period <> btrim(period) or char_length(period) not between 1 and 160)
  ) as invalid_period_rows,
  count(*) filter (
    where school_year is not null
      and (school_year <> btrim(school_year) or char_length(school_year) not between 1 and 40)
  ) as invalid_school_year_rows,
  count(*) filter (
    where event_year is not null
      and event_year not between 1 and 9999
  ) as invalid_event_year_rows,
  count(*) filter (
    where category <> btrim(category)
       or char_length(category) not between 1 and 120
  ) as invalid_category_rows,
  count(*) filter (
    where emotion is not null
      and (emotion <> btrim(emotion) or char_length(emotion) not between 1 and 120)
  ) as invalid_emotion_rows,
  count(*) filter (
    where clarity <> btrim(clarity)
       or char_length(clarity) not between 1 and 120
  ) as invalid_clarity_rows,
  count(*) filter (
    where origin <> btrim(origin)
       or char_length(origin) not between 1 and 120
  ) as invalid_origin_rows,
  count(*) filter (
    where (details ?| array[
      'factual_core',
      'continuity_mode',
      'temporal_precision',
      'uncertain_fields',
      'occurred_on',
      'temporal_note'
    ])
    and not coalesce(
      public.charmaine_memory_semantics_valid(
        details,
        event_year,
        period,
        school_year
      ),
      false
    )
  ) as invalid_v2_semantics_rows
from public.charmaine_memories
where perspective = 'charmaine';

-- 6. Check whether multi-persona tables already exist in this project
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in (
    'persona_identities',
    'persona_surfaces',
    'persona_client_bindings',
    'shared_events',
    'persona_perceptions',
    'persona_memories'
  )
order by table_name;

rollback;
