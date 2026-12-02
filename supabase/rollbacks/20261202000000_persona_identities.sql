-- MANUAL rollback for Step 2, outside the forward migration directory.
-- Review docs/IDENTITY_REGISTRY.md first. This removes registry metadata.
-- RESTRICT deliberately refuses rollback if later objects depend on it.

begin;

drop table public.persona_identities restrict;

commit;
