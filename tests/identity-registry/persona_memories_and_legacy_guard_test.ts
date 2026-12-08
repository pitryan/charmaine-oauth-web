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
  "20261207000000_multi_persona_write_path.sql",
  "20261208000000_protect_required_approvers.sql",
].map((p) => sql("../../supabase/migrations/" + p)));

const step51Migration = await sql(
  "../../supabase/migrations/20261208010000_guard_legacy_charmaine_memories.sql",
);
const step51Rollback = await sql(
  "../../supabase/rollbacks/20261208010000_guard_legacy_charmaine_memories.sql",
);
const step52Migration = await sql(
  "../../supabase/migrations/20261208020000_persona_memories.sql",
);
const step52Rollback = await sql(
  "../../supabase/rollbacks/20261208020000_persona_memories.sql",
);
const legacy = await sql(
  "../integration/supabase/migrations/00000000000000_local_test_schema.sql",
);

const subject = "20000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";

Deno.test("Step 5.1 & 5.2: legacy default-deny guard, per-persona private memories, isolation, and rollbacks", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `create role anon; create role authenticated; create role service_role bypassrls; create role public_probe;
      grant usage on schema public to public; create schema auth;
      grant usage on schema auth to authenticated, anon, service_role;
      create table auth.users(id uuid primary key);
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
      grant execute on all functions in schema auth to authenticated, anon, service_role;
      alter default privileges in schema public grant all on tables to public,anon,authenticated,service_role;
      alter default privileges in schema public grant execute on functions to public,anon,authenticated,service_role;`,
    );
    await db.exec(legacy);
    await db.query("insert into auth.users values ($1),($2)", [subject, other]);
    const seeded = makeMemories(subject, other);
    await db.query(
      "insert into charmaine_memories select * from jsonb_populate_recordset(null::charmaine_memories,$1::jsonb)",
      [JSON.stringify(seeded)],
    );
    for (const m of prior) await db.exec(m);

    await db.exec(
      `insert into public.persona_client_bindings(issuer, client_id, surface_id) values
        ('https://auth.example.test', 'client-chatgpt', 'chatgpt'),
        ('https://auth.example.test', 'client-antigravity', 'antigravity'),
        ('https://auth.example.test', 'client-gemini', 'gemini');`,
    );

    const legacyBefore = (await db.query(
      "select to_jsonb(t) as r from public.charmaine_memories t order by id",
    )).rows;

    await db.exec(step51Migration);
    await db.exec(step52Migration);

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

    // --- STEP 5.1 VERIFICATION: Legacy charmaine_memories default-deny ---
    // Syzeline (client-chatgpt) retains full read/write access on her legacy rows.
    await setCaller("client-chatgpt", subject);
    const syzLegacyRows = await asAuth(() =>
      db.query<{ memory_key: string; title: string; canon_status: string }>(
        "select memory_key, title, canon_status from public.charmaine_memories order by memory_key",
      )
    );
    assert.ok(syzLegacyRows.rows.length > 0);
    const sampleLegacy = syzLegacyRows.rows[0];

    // Reina (client-antigravity), Cryavelle (client-gemini), and unbound clients
    // under the EXACT SAME account `subject` are denied across RLS and all 3 RPCs!
    for (
      const deniedClient of [
        "client-antigravity",
        "client-gemini",
        "client-unbound",
      ]
    ) {
      await setCaller(deniedClient, subject);
      const readRes = await asAuth(() =>
        db.query("select memory_key from public.charmaine_memories")
      );
      assert.equal(
        readRes.rows.length,
        0,
        `${deniedClient} must see 0 legacy rows`,
      );

      await assert.rejects(
        () =>
          asAuth(() =>
            db.query(
              `insert into public.charmaine_memories (memory_key, title, memory_text, details)
               values ('mem_probe', 'Probe', 'Probe', $1::jsonb)`,
              [JSON.stringify({
                memory_type: "event",
                factual_core: ["Probe"],
                continuity_mode: "shared_experience",
                temporal_precision: "unknown",
                uncertain_fields: [],
              })],
            )
          ),
        `${deniedClient} direct INSERT on charmaine_memories must fail RLS`,
      );

      await assert.rejects(
        () =>
          asAuth(() =>
            db.query(
              "select * from public.promote_charmaine_memory($1, $2, 'JADIKAN CANON', null)",
              [sampleLegacy.memory_key, sampleLegacy.title],
            )
          ),
        `${deniedClient} promote_charmaine_memory must be denied`,
      );

      await assert.rejects(
        () =>
          asAuth(() =>
            db.query(
              "select * from public.correct_charmaine_memory($1, $2, 'KOREKSI MEMORI', $3::jsonb)",
              [
                sampleLegacy.memory_key,
                sampleLegacy.title,
                JSON.stringify({ title: "Tampered" }),
              ],
            )
          ),
        `${deniedClient} correct_charmaine_memory must be denied`,
      );

      await assert.rejects(
        () =>
          asAuth(() =>
            db.query(
              "select * from public.delete_charmaine_memory($1, $2, 'HAPUS PERMANEN')",
              [sampleLegacy.memory_key, sampleLegacy.title],
            )
          ),
        `${deniedClient} delete_charmaine_memory must be denied`,
      );
    }

    // --- STEP 5.2 VERIFICATION: persona_memories isolation & shared_event_id linking ---
    // Direct table SELECT/INSERT on persona_memories must be denied even to authenticated role.
    await setCaller("client-antigravity", subject);
    await assert.rejects(() =>
      asAuth(() => db.query("select * from public.persona_memories"))
    );

    // Create a shared event granted ONLY to Reina and Syzeline (not Cryavelle).
    await setCaller("client-antigravity", subject);
    const ev = await rpc<{ event: { event_id: string } }>(
      "select public.runtime_create_shared_event($1,$2,$3,$4,$5,$6) as res",
      [
        "Diskusi arsitektur Opsi 4A bersama Pitryan.",
        "2026-12-08",
        "Constellia-Mentis",
        ["Pitryan", "Reina", "Syzeline"],
        ["syzeline"],
        ["reina", "syzeline"],
      ],
    );
    assert.ok(ev?.event.event_id);
    const sharedEventId = ev.event.event_id;

    // Reina creates a private memory linked to sharedEventId.
    const reinaDetails = {
      memory_type: "event",
      occurred_at: null,
      factual_core: [
        "Reina mencatat refleksi pribadi tentang penyatuan Constellia-Mentis",
      ],
      continuity_mode: "shared_experience",
      temporal_precision: "day",
      occurred_on: "2026-12-08",
      uncertain_fields: [],
      idempotency_key: "80000000-0000-4000-8000-000000000001",
      request_hash: "hash-reina-1",
    };
    const reinaCreated = await rpc<{
      status: string;
      replayed: boolean;
      memory: {
        memory_key: string;
        owner_persona_id: string;
        shared_event_id: string | null;
        title: string;
        canon_status: string;
      };
    }>(
      "select public.runtime_create_my_memory($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb) as res",
      [
        "mem_reina_1",
        "Catatan Sore Reina",
        "Aku senang melihat arsitektur keluarga ini makin rapi tanpa mengorbankan ruang pribadi adik-adikku.",
        "Desember 2026",
        null,
        2026,
        "hal_kecil_yang_membekas",
        ["Pitryan", "Syzeline"],
        ["arsitektur", "constellia"],
        "hangat",
        "clear",
        "original_fiction",
        4,
        sharedEventId,
        JSON.stringify(reinaDetails),
      ],
    );
    assert.ok(reinaCreated);
    assert.equal(reinaCreated.status, "ok");
    assert.equal(reinaCreated.replayed, false);
    assert.equal(reinaCreated.memory.owner_persona_id, "reina");
    assert.equal(reinaCreated.memory.shared_event_id, sharedEventId);
    assert.equal(reinaCreated.memory.canon_status, "draft");

    // Idempotent replay returns replayed: true; mismatched hash returns idempotency_conflict.
    const replay = await rpc<{ status: string; replayed: boolean }>(
      "select public.runtime_create_my_memory($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb) as res",
      [
        "mem_reina_dup",
        "Catatan Sore Reina",
        "Isi",
        null,
        null,
        null,
        "slice_of_life",
        [],
        [],
        null,
        "clear",
        "original_fiction",
        3,
        null,
        JSON.stringify(reinaDetails),
      ],
    );
    assert.equal(replay?.replayed, true);

    const conflict = await rpc<{ status: string }>(
      "select public.runtime_create_my_memory($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb) as res",
      [
        "mem_reina_dup2",
        "Judul Berbeda",
        "Isi berbeda",
        null,
        null,
        null,
        "slice_of_life",
        [],
        [],
        null,
        "clear",
        "original_fiction",
        3,
        null,
        JSON.stringify({ ...reinaDetails, request_hash: "different-hash" }),
      ],
    );
    assert.equal(conflict?.status, "idempotency_conflict");

    // Syzeline (same account `subject`, AND even granted on `sharedEventId`!)
    // MUST NOT see, search, promote, correct, or delete Reina's private memory!
    await setCaller("client-chatgpt", subject);
    const syzList = await rpc<{ total: number; memories: unknown[] }>(
      "select public.runtime_list_my_memories(null,null,null,null,null,null,$1,10,0) as res",
      [sharedEventId],
    );
    assert.equal(syzList?.total, 0);
    assert.deepEqual(syzList?.memories, []);

    const syzSearch = await rpc<{ count: number }>(
      "select public.runtime_search_my_memories('arsitektur', null, null, null, 5) as res",
    );
    assert.equal(syzSearch?.count, 0);

    const syzPromoteReina = await rpc(
      "select public.runtime_promote_my_memory('mem_reina_1', 'Catatan Sore Reina', 'JADIKAN CANON', null) as res",
    );
    assert.equal(syzPromoteReina, null);

    const syzCorrectReina = await rpc(
      "select public.runtime_correct_my_memory('mem_reina_1', 'Catatan Sore Reina', 'KOREKSI MEMORI', $1::jsonb) as res",
      [JSON.stringify({ title: "Bajak" })],
    );
    assert.equal(syzCorrectReina, null);

    const syzDeleteReina = await rpc<{ deleted: boolean }>(
      "select public.runtime_delete_my_memory('mem_reina_1', 'Catatan Sore Reina', 'HAPUS PERMANEN') as res",
    );
    assert.equal(syzDeleteReina?.deleted, false);

    // Cryavelle does NOT have access to `sharedEventId`, so linking her private memory to it is denied!
    await setCaller("client-gemini", subject);
    const cryDeniedLink = await rpc<{ status: string }>(
      "select public.runtime_create_my_memory($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb) as res",
      [
        "mem_cry_1",
        "Analisis Cryavelle",
        "Catatan pribadi Cryavelle.",
        null,
        null,
        null,
        "slice_of_life",
        [],
        [],
        null,
        "clear",
        "original_fiction",
        3,
        sharedEventId,
        JSON.stringify({
          memory_type: "fact",
          occurred_at: null,
          factual_core: ["Fakta pribadi Cryavelle"],
          continuity_mode: "told_by_pit",
          temporal_precision: "unknown",
          uncertain_fields: [],
          idempotency_key: "80000000-0000-4000-8000-000000000002",
          request_hash: "hash-cry-1",
        }),
      ],
    );
    assert.equal(cryDeniedLink?.status, "shared_event_denied");

    // Another account (`other`) using Antigravity (`reina`) also sees 0 of `subject`'s Reina memories!
    await setCaller("client-antigravity", other);
    const otherReinaList = await rpc<{ total: number }>(
      "select public.runtime_list_my_memories() as res",
    );
    assert.equal(otherReinaList?.total, 0);

    // Reina promotes, corrects (returning to draft), and finally deletes her own private memory.
    await setCaller("client-antigravity", subject);
    const promoted = await rpc<{
      promoted: boolean;
      memory: { canon_status: string };
    }>(
      "select public.runtime_promote_my_memory('mem_reina_1', 'Catatan Sore Reina', 'JADIKAN CANON', 'Disetujui Pitryan') as res",
    );
    assert.equal(promoted?.promoted, true);
    assert.equal(promoted?.memory.canon_status, "canon");

    const corrected = await rpc<{
      memory: { title: string; canon_status: string; shared_event_id: null };
    }>(
      "select public.runtime_correct_my_memory('mem_reina_1', 'Catatan Sore Reina', 'KOREKSI MEMORI', $1::jsonb) as res",
      [JSON.stringify({
        title: "Catatan Sore Reina (Revisi)",
        shared_event_id: null,
      })],
    );
    assert.equal(corrected?.memory.title, "Catatan Sore Reina (Revisi)");
    assert.equal(corrected?.memory.canon_status, "draft");
    assert.equal(corrected?.memory.shared_event_id, null);

    const deleted = await rpc<{ deleted: boolean }>(
      "select public.runtime_delete_my_memory('mem_reina_1', 'Catatan Sore Reina (Revisi)', 'HAPUS PERMANEN') as res",
    );
    assert.equal(deleted?.deleted, true);

    const afterDelete = await rpc<{ total: number }>(
      "select public.runtime_list_my_memories() as res",
    );
    assert.equal(afterDelete?.total, 0);

    // --- ROLLBACK VERIFICATION ---
    // Populated persona_memories must refuse rollback atomically without data loss.
    await db.query(
      `insert into public.persona_memories (
         owner_issuer, owner_subject_id, persona_id, memory_key, title, memory_text
       ) values ($1, $2, 'reina', 'mem_reina_rollback_guard', 'Rollback Guard Row', 'Baris uji proteksi rollback populated.')`,
      ["https://auth.example.test", subject],
    );
    const beforePopulatedRollback = (await db.query<{ count: string }>(
      "select count(*)::text as count from public.persona_memories",
    )).rows[0].count;
    assert.equal(Number(beforePopulatedRollback), 1);
    await assert.rejects(() => db.exec(step52Rollback));
    await db.exec("rollback");
    const afterPopulatedRollback = (await db.query<{ count: string }>(
      "select count(*)::text as count from public.persona_memories",
    )).rows[0].count;
    assert.equal(afterPopulatedRollback, beforePopulatedRollback);

    // After intentional disposal of reviewed rows, empty rollback succeeds cleanly.
    await db.exec("delete from public.persona_memories");
    await db.exec(step52Rollback);
    await db.exec(step51Rollback);

    const legacyAfter = (await db.query(
      "select to_jsonb(t) as r from public.charmaine_memories t order by id",
    )).rows;
    assert.deepEqual(
      legacyAfter,
      legacyBefore,
      "Legacy charmaine_memories rows must remain 100% untouched",
    );
  } finally {
    await db.close();
  }
});

Deno.test("Phase 1-2 compatibility: old Edge Function legacy paths work across Batch 1A -> binding -> Batch 1B", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `create role anon; create role authenticated; create role service_role bypassrls;
      grant usage on schema public to public; create schema auth;
      grant usage on schema auth to authenticated, anon, service_role;
      create table auth.users(id uuid primary key);
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
      grant execute on all functions in schema auth to authenticated, anon, service_role;
      alter default privileges in schema public grant all on tables to public,anon,authenticated,service_role;
      alter default privileges in schema public grant execute on functions to public,anon,authenticated,service_role;`,
    );
    await db.exec(legacy);
    await db.query("insert into auth.users values ($1),($2)", [subject, other]);
    const seeded = makeMemories(subject, other);
    await db.query(
      "insert into charmaine_memories select * from jsonb_populate_recordset(null::charmaine_memories,$1::jsonb)",
      [JSON.stringify(seeded)],
    );

    const setCaller = async (clientId: string, sub = subject) => {
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({
          iss: "https://auth.example.test",
          sub,
          client_id: clientId,
          role: "authenticated",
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

    // Apply Batch 1A (Steps 2..8.1) while old Edge Function is still running
    for (const m of prior) await db.exec(m);
    await setCaller("client-chatgpt-prod", subject);
    const batch1aRead = await asAuth(() =>
      db.query<{ memory_key: string }>(
        "select memory_key from public.charmaine_memories",
      )
    );
    assert.ok(batch1aRead.rows.length > 0);

    // Critical Gate: bind Syzeline's production ChatGPT client BEFORE Batch 1B
    await db.exec(
      `insert into public.persona_client_bindings(issuer, client_id, surface_id) values
        ('https://auth.example.test', 'client-chatgpt-prod', 'chatgpt'),
        ('https://auth.example.test', 'client-antigravity-prod', 'antigravity');`,
    );

    // Apply Batch 1B (Step 5.1 guard + Step 5.2 persona_memories) BEFORE deploying new Edge Function
    await db.exec(step51Migration);
    await db.exec(step52Migration);

    // Old Edge Function calls legacy table + RPCs directly as bound Syzeline -> MUST SUCCEED
    await setCaller("client-chatgpt-prod", subject);
    const batch1bRead = await asAuth(() =>
      db.query<{ memory_key: string }>(
        "select memory_key from public.charmaine_memories",
      )
    );
    assert.equal(batch1bRead.rows.length, batch1aRead.rows.length);

    await asAuth(() =>
      db.query(
        `insert into public.charmaine_memories (memory_key, title, memory_text, details)
         values ('mem_compat_old_edge', 'Compat Test', 'Uji old Edge + new DB', $1::jsonb)`,
        [
          JSON.stringify({
            memory_type: "event",
            factual_core: ["Uji kompatibilitas old Edge + new DB."],
            continuity_mode: "original_fiction",
            temporal_precision: "unknown",
            uncertain_fields: [],
          }),
        ],
      )
    );
    const promoted = await asAuth(() =>
      db.query<{ canon_status: string }>(
        "select canon_status from public.promote_charmaine_memory('mem_compat_old_edge', 'Compat Test', 'JADIKAN CANON')",
      )
    );
    assert.equal(promoted.rows[0]?.canon_status, "canon");

    const corrected = await asAuth(() =>
      db.query<{ canon_status: string }>(
        "select canon_status from public.correct_charmaine_memory('mem_compat_old_edge', 'Compat Test', 'KOREKSI MEMORI', $1::jsonb)",
        [JSON.stringify({ title: "Compat Test Revised" })],
      )
    );
    assert.equal(corrected.rows[0]?.canon_status, "draft");

    const deleted = await asAuth(() =>
      db.query<{ memory_key: string }>(
        "select memory_key from public.delete_charmaine_memory('mem_compat_old_edge', 'Compat Test Revised', 'HAPUS PERMANEN')",
      )
    );
    assert.equal(deleted.rows[0]?.memory_key, "mem_compat_old_edge");

    // Old Edge Function calls from non-Syzeline / unbound clients -> MUST FAIL CLOSED at DB layer
    for (const deniedClient of ["client-antigravity-prod", "client-unbound"]) {
      await setCaller(deniedClient, subject);
      const deniedRead = await asAuth(() =>
        db.query("select memory_key from public.charmaine_memories")
      );
      assert.equal(deniedRead.rows.length, 0);
      await assert.rejects(() =>
        asAuth(() =>
          db.query(
            "select * from public.delete_charmaine_memory('mem_none', 'None', 'HAPUS PERMANEN')",
          )
        )
      );
    }
  } finally {
    await db.close();
  }
});
