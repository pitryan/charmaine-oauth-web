-- Disposable local POC only; load persona_perceptions.sql first.
-- Client IDs/issuer/account here are synthetic. No production registrations.
insert into public.persona_client_bindings(issuer, client_id, surface_id) values
  ('https://auth.example.test', 'fixture-chatgpt', 'chatgpt'),
  ('https://auth.example.test', 'fixture-antigravity', 'antigravity'),
  ('https://auth.example.test', 'fixture-gemini', 'gemini');
insert into public.shared_event_access(shared_event_id, owner_issuer, owner_subject_id) values
  ('40000000-0000-4000-8000-000000000001', 'https://auth.example.test', '20000000-0000-4000-8000-000000000001');
insert into public.shared_event_persona_grants(shared_event_id, persona_id) values
  ('40000000-0000-4000-8000-000000000001', 'syzeline'),
  ('40000000-0000-4000-8000-000000000001', 'cryavelle');
-- Perceptions remain private. The test performs and revokes the explicit share.
