-- DISPOSABLE TEST PROJECT ONLY, never copy into production migrations.
-- Allows the isolated fixture controller to seed and revoke access via REST.
-- Authenticated request tests still use genuine end-user OAuth tokens.
grant select, insert, update, delete on public.shared_events,
  public.persona_perceptions, public.persona_client_bindings,
  public.shared_event_access, public.shared_event_persona_grants,
  public.persona_perception_grants to service_role;
grant select on public.persona_identities, public.persona_surfaces to service_role;
