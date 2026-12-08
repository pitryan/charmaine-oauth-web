import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { makeMemories } from "../integration/fixtures.ts";

const sql = (path: string) => Deno.readTextFile(new URL(path, import.meta.url));
const prior = await Promise.all([
  "20261202000000_persona_identities.sql",
  "20261202010000_shared_events.sql",
  "20261202020000_persona_perceptions.sql",
  "20261202030000_persona_access_boundary.sql",
  "20261202040000_persona_runtime_reads.sql",
  "20261203000000_reina_antigravity.sql",
].map((p) => sql("../../supabase/migrations/" + p)));

const migration = await sql(
  "../../supabase/migrations/20261207000000_multi_persona_write_path.sql",
);
const rollback = await sql(
  "../../supabase/rollbacks/20261207000000_multi_persona_write_path.sql",
);
const legacy = await sql(
  "../integration/supabase/migrations/00000000000000_local_test_schema.sql",
);

const subject = "20000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";

Deno.test("Step 8: multi-persona write path, consensus, isolation, and rollback", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `create role anon; create role authenticated; create role service_role bypassrls; create role public_probe;
      grant usage on schema public to public; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
      alter default privileges in schema public grant all on tables to public,anon,authenticated,service_role;
      alter default privileges in schema public grant execute on functions to public,anon,authenticated,service_role;`,
    );
    await db.exec(legacy);
    await db.query("insert into auth.users values ($1),($2)", [subject, other]);
    await db.query(
      "insert into charmaine_memories select * from jsonb_populate_recordset(null::charmaine_memories,$1::jsonb)",
      [JSON.stringify(makeMemories(subject, other))],
    );
    for (const m of prior) await db.exec(m);

    // Seed exact client bindings for all three surfaces.
    await db.exec(
      `insert into public.persona_client_bindings(issuer, client_id, surface_id) values
        ('https://auth.example.test', 'client-chatgpt', 'chatgpt'),
        ('https://auth.example.test', 'client-antigravity', 'antigravity'),
        ('https://auth.example.test', 'client-gemini', 'gemini');`,
    );

    const legacyBefore = (await db.query(
      "select to_jsonb(t) as r from public.charmaine_memories t order by id",
    )).rows;

    await db.exec(migration);

    const setCaller = async (
      clientId: string,
      sub = subject,
      role = "authenticated",
    ) => {
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({
          iss: "https://auth.example.test",
          sub,
          client_id: clientId,
          role,
          aud: "authenticated",
          exp: Math.floor(Date.now() / 1000) + 600,
        }),
      ]);
    };

    const asAuth = async <T>(fn: () => Promise<T>) => {
      await db.exec("set role authenticated");
      try {
        return await fn();
      } finally {
        await db.exec("reset role");
      }
    };

    const rpc = async <T = Record<string, unknown>>(
      fnSql: string,
      params: unknown[] = [],
    ): Promise<T | null> => {
      const res = await asAuth(() =>
        db.query<{ res: T | null }>(fnSql, params)
      );
      return res.rows[0]?.res ?? null;
    };

    // 1. Syzeline creates a shared event with Reina as co-approver and Cryavelle as reader-only.
    await setCaller("client-chatgpt");
    const created = await rpc<{
      status: string;
      event: {
        event_id: string;
        canon_status: string;
        version: number;
        required_approvers: string[];
        created_by_persona_id: string;
      };
    }>(
      "select public.runtime_create_shared_event($1,$2,$3,$4,$5,$6) as res",
      [
        "Pertemuan pertama Syzeline dan Reina di Pelita.",
        "2015-07-20",
        "Sekolah Pelita",
        ["Pitryan", "Syzeline", "Reina"],
        ["cryavelle"],
        ["syzeline", "reina"],
      ],
    );
    assert.ok(created);
    assert.equal(created.status, "ok");
    assert.equal(created.event.canon_status, "draft");
    assert.equal(created.event.version, 1);
    assert.deepEqual(created.event.required_approvers, ["reina", "syzeline"]);
    assert.equal(created.event.created_by_persona_id, "syzeline");
    const eventId = created.event.event_id;

    // 2. Cryavelle can read/list the event, but cannot approve it (not in required_approvers).
    await setCaller("client-gemini");
    const cryList = await rpc<
      { total: number; events: { event_id: string }[] }
    >(
      "select public.runtime_list_shared_events(null, $1, 20, 0) as res",
      ["Pelita"],
    );
    assert.equal(cryList?.total, 1);
    const cryApprove = await rpc(
      "select public.runtime_approve_shared_event($1, 1, null) as res",
      [eventId],
    );
    assert.equal(cryApprove, null);

    // 3. Revoking Reina's read grant is blocked while Reina is in required_approvers; Cryavelle's can be revoked.
    await setCaller("client-chatgpt");
    const lockCheck = await rpc<{ status: string }>(
      "select public.runtime_set_shared_event_grant($1, 'reina', false) as res",
      [eventId],
    );
    assert.equal(lockCheck?.status, "required_approver_locked");

    const revokeCry = await rpc<{ status: string; granted: boolean }>(
      "select public.runtime_set_shared_event_grant($1, 'cryavelle', false) as res",
      [eventId],
    );
    assert.equal(revokeCry?.status, "ok");
    assert.equal(revokeCry?.granted, false);

    // 4. Syzeline approves v1, then tries to canonize before Reina approves -> consensus_pending.
    const syzApp1 = await rpc<{
      status: string;
      consensus: { pending_approvers: string[]; ready_for_canon: boolean };
    }>(
      "select public.runtime_approve_shared_event($1, 1, 'Setuju v1') as res",
      [eventId],
    );
    assert.equal(syzApp1?.status, "ok");
    assert.deepEqual(syzApp1?.consensus.pending_approvers, ["reina"]);
    assert.equal(syzApp1?.consensus.ready_for_canon, false);

    const earlyCanon = await rpc<{
      status: string;
      pending_approvers: string[];
    }>(
      "select public.runtime_canonize_shared_event($1, 1, 'JADIKAN CANON', null) as res",
      [eventId],
    );
    assert.equal(earlyCanon?.status, "consensus_pending");
    assert.deepEqual(earlyCanon?.pending_approvers, ["reina"]);

    // 5. Reina edits the draft -> version bumps to 2, invalidating Syzeline's v1 approval.
    await setCaller("client-antigravity");
    const staleEdit = await rpc<{ status: string; current_version: number }>(
      "select public.runtime_update_shared_event($1, 99, 'Stale', null, false, null, false, null, null, false) as res",
      [eventId],
    );
    assert.equal(staleEdit?.status, "version_conflict");
    assert.equal(staleEdit?.current_version, 1);

    const reinaEdit = await rpc<{
      status: string;
      event: { version: number; approved_by_for_current_version: string[] };
    }>(
      "select public.runtime_update_shared_event($1, 1, $2, null, false, null, false, null, null, false) as res",
      [
        eventId,
        "Pertemuan pertama Syzeline dan Reina di gerbang Sekolah Pelita.",
      ],
    );
    assert.equal(reinaEdit?.status, "ok");
    assert.equal(reinaEdit?.event.version, 2);
    assert.deepEqual(reinaEdit?.event.approved_by_for_current_version, []);

    const migration81 = await sql(
      "../../supabase/migrations/20261208000000_protect_required_approvers.sql",
    );
    await db.exec(migration81);

    // 5b. Unilateral removal of another required_approver is denied.
    const removeSyz = await rpc<
      { status: string; blocked_personas: string[] }
    >(
      "select public.runtime_update_shared_event($1, 2, null, null, false, null, false, null, $2, false) as res",
      [eventId, ["reina"]],
    );
    assert.equal(removeSyz?.status, "required_approver_removal_denied");
    assert.deepEqual(removeSyz?.blocked_personas, ["syzeline"]);

    // 6. Both Reina and Syzeline approve v2 -> canonize succeeds with persona_reported assurance.
    const reinaApp2 = await rpc<{ status: string }>(
      "select public.runtime_approve_shared_event($1, 2, null) as res",
      [eventId],
    );
    assert.equal(reinaApp2?.status, "ok");

    await setCaller("client-chatgpt");
    const syzApp2 = await rpc<{
      status: string;
      consensus: { ready_for_canon: boolean };
    }>(
      "select public.runtime_approve_shared_event($1, 2, null) as res",
      [eventId],
    );
    assert.equal(syzApp2?.consensus.ready_for_canon, true);

    const canonized = await rpc<{
      status: string;
      event: { canon_status: string; canon_assurance: string };
    }>(
      "select public.runtime_canonize_shared_event($1, 2, 'JADIKAN CANON', 'Disepakati bersama Pitryan') as res",
      [eventId],
    );
    assert.equal(canonized?.status, "ok");
    assert.equal(canonized?.event.canon_status, "canon");
    assert.equal(canonized?.event.canon_assurance, "persona_reported");

    // 7. Perceptions remain independent & private by default.
    const syzPer = await rpc<{
      status: string;
      perception: {
        perception_id: string;
        canon_status: string;
        version: number;
      };
    }>(
      "select public.runtime_upsert_my_perception($1, $2, null, false) as res",
      [eventId, "Aku merasa sedikit canggung tapi senang bertemu Kak Reina."],
    );
    assert.equal(syzPer?.status, "ok");
    assert.equal(syzPer?.perception.canon_status, "draft");
    const syzPerId = syzPer!.perception.perception_id;

    // Reina cannot see Syzeline's private perception yet.
    await setCaller("client-antigravity");
    const reinaPerListBefore = await rpc<{ perceptions: unknown[] }>(
      "select public.runtime_list_event_perceptions($1) as res",
      [eventId],
    );
    assert.equal(reinaPerListBefore?.perceptions.length, 0);

    // Reina cannot share or canonize Syzeline's perception.
    assert.equal(
      await rpc(
        "select public.runtime_set_my_perception_grant($1, 'reina', true) as res",
        [syzPerId],
      ),
      null,
    );
    assert.equal(
      await rpc(
        "select public.runtime_canonize_my_perception($1, 1, 'JADIKAN CANON', null) as res",
        [syzPerId],
      ),
      null,
    );

    // Syzeline shares her perception with Reina and canonizes it independently.
    await setCaller("client-chatgpt");
    const sharedPer = await rpc<{ status: string; granted: boolean }>(
      "select public.runtime_set_my_perception_grant($1, 'reina', true) as res",
      [syzPerId],
    );
    assert.equal(sharedPer?.granted, true);
    const canonPer = await rpc<{
      status: string;
      perception: { canon_status: string; canon_assurance: string };
    }>(
      "select public.runtime_canonize_my_perception($1, 1, 'JADIKAN CANON', null) as res",
      [syzPerId],
    );
    assert.equal(canonPer?.perception.canon_status, "canon");
    assert.equal(canonPer?.perception.canon_assurance, "persona_reported");

    // Reina sees Syzeline's perception with owner_persona_id = syzeline, access_basis = explicit_grant.
    await setCaller("client-antigravity");
    const reinaPerListAfter = await rpc<{
      perceptions: {
        owner_persona_id: string;
        reader_persona_id: string;
        access_basis: string;
      }[];
    }>(
      "select public.runtime_list_event_perceptions($1) as res",
      [eventId],
    );
    assert.equal(reinaPerListAfter?.perceptions.length, 1);
    assert.equal(
      reinaPerListAfter?.perceptions[0].owner_persona_id,
      "syzeline",
    );
    assert.equal(reinaPerListAfter?.perceptions[0].reader_persona_id, "reina");
    assert.equal(
      reinaPerListAfter?.perceptions[0].access_basis,
      "explicit_grant",
    );

    // 8. Account isolation: other account cannot read/list/modify subject's event.
    await setCaller("client-chatgpt", other);
    const otherList = await rpc<{ total: number }>(
      "select public.runtime_list_shared_events(null, null, 20, 0) as res",
    );
    assert.equal(otherList?.total, 0);
    assert.equal(
      await rpc(
        "select public.runtime_approve_shared_event($1, 2, null) as res",
        [eventId],
      ),
      null,
    );

    // 9. Direct table access for authenticated/anon is denied.
    await assert.rejects(() =>
      asAuth(() => db.query("select * from public.constellia_audit_log"))
    );
    await assert.rejects(() =>
      asAuth(() => db.query("select * from public.shared_event_approvals"))
    );

    // Legacy rows remain untouched.
    const legacyAfter = (await db.query(
      "select to_jsonb(t) as r from public.charmaine_memories t order by id",
    )).rows;
    assert.deepEqual(legacyAfter, legacyBefore);

    // 10. Guarded rollback refuses populated Step 8 tables/metadata without data loss.
    const auditBefore = (await db.query<{ count: string }>(
      "select count(*)::text as count from public.constellia_audit_log",
    )).rows[0].count;
    assert.ok(Number(auditBefore) > 0);
    await assert.rejects(() => db.exec(rollback));
    await db.exec("rollback");
    const auditAfterRefusal = (await db.query<{ count: string }>(
      "select count(*)::text as count from public.constellia_audit_log",
    )).rows[0].count;
    assert.equal(auditAfterRefusal, auditBefore);

    // After intentional disposal of Step 8 rows/metadata, clean rollback succeeds.
    await db.exec(
      `delete from public.constellia_audit_log;
       delete from public.shared_event_approvals;
       delete from public.shared_event_required_approvers;
       delete from public.persona_perception_grants;
       delete from public.persona_perceptions;
       delete from public.shared_event_persona_grants;
       delete from public.shared_event_access;
       delete from public.shared_events;`,
    );
    await db.exec(rollback);
    const step8Tables = (await db.query<{ n: string }>(
      "select relname as n from pg_class where relnamespace='public'::regnamespace and relname in ('shared_event_required_approvers','shared_event_approvals','constellia_audit_log')",
    )).rows;
    assert.equal(step8Tables.length, 0);
  } finally {
    await db.close();
  }
});
