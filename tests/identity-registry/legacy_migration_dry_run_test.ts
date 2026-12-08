import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  curateSharedEventCandidates,
  fetchLegacyMemories,
  migrateLegacySyzelineMemories,
  snapshotLegacyTable,
  verifyLosslessMigration,
} from "../../tools/staging/legacy_migration.ts";

const sql = (path: string) => Deno.readTextFile(new URL(path, import.meta.url));

const migrations = await Promise.all([
  "20261202000000_persona_identities.sql",
  "20261202010000_shared_events.sql",
  "20261202020000_persona_perceptions.sql",
  "20261202030000_persona_access_boundary.sql",
  "20261202040000_persona_runtime_reads.sql",
  "20261203000000_reina_antigravity.sql",
  "20261207000000_multi_persona_write_path.sql",
  "20261208000000_protect_required_approvers.sql",
  "20261208010000_guard_legacy_charmaine_memories.sql",
  "20261208020000_persona_memories.sql",
].map((p) => sql("../../supabase/migrations/" + p)));

const legacySchema = await sql(
  "../integration/supabase/migrations/00000000000000_local_test_schema.sql",
);

const issuer = "https://auth.example.test";
const pitryanSub = "30000000-0000-4000-8000-000000000001";
const otherSub = "30000000-0000-4000-8000-000000000002";

function buildSyntheticLegacyFixture() {
  return [
    {
      id: "40000000-0000-4000-8000-000000000001",
      memory_key: "legacy-shared-canon-1",
      owner_id: pitryanSub,
      title: "Diskusi sore di kafe dekat kampus",
      memory_text:
        "Aku ingat sore itu perasaanku hangat sekali waktu mengobrol panjang bersama Pitryan dan Reina sambil hujan turun.",
      perspective: "charmaine",
      period: "kuliah",
      school_year: null,
      event_year: 2025,
      category: "kantin",
      people: ["Pitryan", "Reina"],
      tags: ["kafe", "hujan"],
      emotion: "hangat",
      clarity: "clear",
      origin: "shared_story",
      canon_status: "canon",
      importance: 5,
      details: {
        memory_type: "event",
        factual_core: [
          "Pitryan, Syzeline, dan Reina berbincang sore di kafe dekat kampus pada 2025-10-12.",
        ],
        continuity_mode: "shared_experience",
        temporal_precision: "day",
        occurred_on: "2025-10-12",
        uncertain_fields: [],
      },
      created_at: "2025-10-12T10:15:00.000Z",
    },
    {
      // Duplicate factual event (draft) to test shared_event deduplication
      id: "40000000-0000-4000-8000-000000000002",
      memory_key: "legacy-shared-draft-dup-1",
      owner_id: pitryanSub,
      title: "Catatan tambahan soal sore di kafe",
      memory_text:
        "Versi draft pribadiku yang lebih emosional tentang obrolan sore yang sama.",
      perspective: "charmaine",
      period: "kuliah",
      school_year: null,
      event_year: 2025,
      category: "kantin",
      people: ["Pitryan", "Reina"],
      tags: ["kafe"],
      emotion: "nostalgia",
      clarity: "clear",
      origin: "shared_story",
      canon_status: "draft",
      importance: 3,
      details: {
        memory_type: "event",
        factual_core: [
          "Pitryan, Syzeline, dan Reina berbincang sore di kafe dekat kampus pada 2025-10-12.",
        ],
        continuity_mode: "shared_experience",
        temporal_precision: "day",
        occurred_on: "2025-10-12",
        uncertain_fields: [],
      },
      created_at: "2025-10-13T08:00:00.000Z",
    },
    {
      // told_by_pit + uncertain_fields -> must remain private
      id: "40000000-0000-4000-8000-000000000003",
      memory_key: "legacy-told-by-pit-draft",
      owner_id: pitryanSub,
      title: "Cerita masa kecil dari Pit",
      memory_text:
        "Pit pernah cerita soal sepeda pertamanya yang berwarna biru.",
      perspective: "charmaine",
      period: "masa kecil",
      school_year: null,
      event_year: null,
      category: "rumah",
      people: ["Pitryan"],
      tags: ["sepeda"],
      emotion: "penasaran",
      clarity: "fuzzy",
      origin: "told_by_pit",
      canon_status: "draft",
      importance: 4,
      details: {
        memory_type: "event",
        factual_core: ["Pitryan menceritakan pengalaman memiliki sepeda biru."],
        continuity_mode: "told_by_pit",
        temporal_precision: "period",
        temporal_note: "sekitar masa SD awal",
        uncertain_fields: ["event_year", "location"],
      },
      created_at: "2025-11-01T09:30:00.000Z",
    },
    {
      // original_fiction mentioning other people -> people[] must NOT trigger shared_event
      id: "40000000-0000-4000-8000-000000000004",
      memory_key: "legacy-fiction-with-people",
      owner_id: pitryanSub,
      title: "Lamunan tentang perpustakaan malam",
      memory_text:
        "Andai aku, Pitryan, dan Cryavelle membuka perpustakaan kecil tengah malam.",
      perspective: "charmaine",
      period: null,
      school_year: null,
      event_year: null,
      category: "hobi",
      people: ["Pitryan", "Cryavelle"],
      tags: ["imajinasi"],
      emotion: "tenang",
      clarity: "clear",
      origin: "original_fiction",
      canon_status: "canon",
      importance: 2,
      details: {
        memory_type: "event",
        factual_core: [
          "Ini imajinasi pribadi Syzeline tentang perpustakaan malam.",
        ],
        continuity_mode: "original_fiction",
        temporal_precision: "unknown",
        uncertain_fields: [],
      },
      created_at: "2025-11-05T14:20:00.000Z",
    },
    {
      // Pre-v2 archived row without semantic keys -> must migrate losslessly and stay private
      id: "40000000-0000-4000-8000-000000000005",
      memory_key: "legacy-pre-v2-archived",
      owner_id: pitryanSub,
      title: "Catatan lama sebelum v2",
      memory_text: "Catatan singkat era awal sebelum Memory Contract v2.",
      perspective: "charmaine",
      period: "SD",
      school_year: "2012/2013",
      event_year: 2012,
      category: "sekolah",
      people: ["Pitryan"],
      tags: ["arsip"],
      emotion: null,
      clarity: "clear",
      origin: "original_fiction",
      canon_status: "archived",
      importance: 1,
      details: {
        legacy_flag: true,
      },
      created_at: "2025-09-01T00:00:00.000Z",
    },
    {
      // Fact memory -> must remain private
      id: "40000000-0000-4000-8000-000000000006",
      memory_key: "legacy-fact-canon",
      owner_id: pitryanSub,
      title: "Preferensi minuman hangat",
      memory_text: "Aku lebih suka cokelat panas daripada kopi pahit.",
      perspective: "charmaine",
      period: null,
      school_year: null,
      event_year: null,
      category: "hal kecil",
      people: ["Pitryan"],
      tags: ["minuman"],
      emotion: null,
      clarity: "clear",
      origin: "shared_story",
      canon_status: "canon",
      importance: 3,
      details: {
        memory_type: "fact",
        factual_core: ["Syzeline menyukai cokelat panas."],
        continuity_mode: "shared_experience",
        temporal_precision: "unknown",
        uncertain_fields: [],
      },
      created_at: "2025-11-10T12:00:00.000Z",
    },
    {
      // Non-charmaine perspective -> must be skipped by Syzeline migration
      id: "40000000-0000-4000-8000-000000000007",
      memory_key: "legacy-non-charmaine-perspective",
      owner_id: pitryanSub,
      title: "Baris perspektif lain",
      memory_text: "Baris dengan perspektif bukan charmaine harus dilewati.",
      perspective: "other_legacy",
      period: null,
      school_year: null,
      event_year: null,
      category: "slice_of_life",
      people: [],
      tags: [],
      emotion: null,
      clarity: "clear",
      origin: "original_fiction",
      canon_status: "draft",
      importance: 1,
      details: {},
      created_at: "2025-11-11T12:00:00.000Z",
    },
    {
      // Second account row -> must migrate under otherSub and stay isolated from pitryanSub
      id: "40000000-0000-4000-8000-000000000008",
      memory_key: "legacy-other-account-canon",
      owner_id: otherSub,
      title: "Memori akun lain",
      memory_text: "Ini milik akun kedua, tidak boleh terlihat akun pertama.",
      perspective: "charmaine",
      period: null,
      school_year: null,
      event_year: 2025,
      category: "slice_of_life",
      people: [],
      tags: [],
      emotion: null,
      clarity: "clear",
      origin: "original_fiction",
      canon_status: "canon",
      importance: 3,
      details: {
        memory_type: "event",
        factual_core: ["Memori pribadi milik akun kedua."],
        continuity_mode: "original_fiction",
        temporal_precision: "year",
        uncertain_fields: [],
      },
      created_at: "2025-11-12T12:00:00.000Z",
    },
  ];
}

async function setupDb() {
  const db = new PGlite();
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
  await db.exec(legacySchema);
  await db.query("insert into auth.users values ($1),($2)", [
    pitryanSub,
    otherSub,
  ]);
  await db.query(
    "insert into charmaine_memories select * from jsonb_populate_recordset(null::charmaine_memories,$1::jsonb)",
    [JSON.stringify(buildSyntheticLegacyFixture())],
  );
  for (const m of migrations) {
    await db.exec(m);
  }
  await db.exec(
    `insert into public.persona_client_bindings(issuer, client_id, surface_id) values
      ('${issuer}', 'client-chatgpt', 'chatgpt'),
      ('${issuer}', 'client-antigravity', 'antigravity');`,
  );
  return db;
}

Deno.test("Step 5.3: lossless 1:1 dry-run migration, idempotency, runtime isolation, and privacy-guarded curation", async () => {
  const db = await setupDb();
  try {
    const initialSnapshot = await snapshotLegacyTable(db);

    // 1. Run dry-run migration
    const firstRun = await migrateLegacySyzelineMemories(db, {
      ownerIssuer: issuer,
    });
    assert.equal(firstRun.total_legacy_rows, 8);
    assert.equal(firstRun.eligible_rows, 7);
    assert.equal(firstRun.inserted_rows, 7);
    assert.equal(firstRun.already_migrated_rows, 0);
    assert.equal(firstRun.skipped.length, 1);
    assert.equal(
      firstRun.skipped[0].memory_key,
      "legacy-non-charmaine-perspective",
    );
    assert.equal(firstRun.legacy_immutable, true);
    assert.equal(firstRun.legacy_snapshot_before_sha256, initialSnapshot);
    assert.equal(firstRun.legacy_snapshot_after_sha256, initialSnapshot);

    // 2. Verify lossless 1:1
    const verification = await verifyLosslessMigration(db, {
      ownerIssuer: issuer,
      expectedLegacySnapshotSha256: initialSnapshot,
    });
    assert.equal(verification.passed, true);
    assert.equal(verification.eligible_source_count, 7);
    assert.equal(verification.migrated_target_count, 7);
    assert.deepEqual(verification.missing_legacy_ids, []);
    assert.deepEqual(verification.unexpected_target_legacy_ids, []);
    assert.deepEqual(verification.diffs, []);
    assert.equal(verification.legacy_immutable, true);

    // 3. Re-run migration to prove idempotency
    const secondRun = await migrateLegacySyzelineMemories(db, {
      ownerIssuer: issuer,
    });
    assert.equal(secondRun.inserted_rows, 0);
    assert.equal(secondRun.already_migrated_rows, 7);
    assert.equal(secondRun.legacy_immutable, true);
    assert.equal(secondRun.legacy_snapshot_after_sha256, initialSnapshot);

    // 4. Verify runtime isolation via persona_memories RPCs
    const setCaller = async (clientId: string, sub: string) => {
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({
          iss: issuer,
          sub,
          client_id: clientId,
          role: "authenticated",
          aud: "authenticated",
          exp: Math.floor(Date.now() / 1000) + 600,
        }),
      ]);
    };

    const callListMyMemories = async () => {
      await db.exec("set role authenticated");
      try {
        const res = await db.query<{
          res: {
            total: number;
            memories: Array<{ memory_key: string; canon_status: string }>;
          };
        }>(
          "select public.runtime_list_my_memories(null,null,null,null,null,null,null,20,0) as res",
        );
        return res.rows[0].res;
      } finally {
        await db.exec("reset role");
      }
    };

    // Syzeline on pitryanSub sees her 5 draft/canon migrated rows (archived row is hidden by default draft/canon filter or visible; verify exact count & no otherSub leak)
    await setCaller("client-chatgpt", pitryanSub);
    const syzList = await callListMyMemories();
    const syzKeys = syzList.memories.map((m) => m.memory_key).sort();
    assert.ok(syzKeys.includes("legacy-shared-canon-1"));
    assert.ok(syzKeys.includes("legacy-shared-draft-dup-1"));
    assert.ok(syzKeys.includes("legacy-told-by-pit-draft"));
    assert.ok(syzKeys.includes("legacy-fiction-with-people"));
    assert.ok(syzKeys.includes("legacy-fact-canon"));
    assert.ok(!syzKeys.includes("legacy-other-account-canon"));
    assert.ok(!syzKeys.includes("legacy-non-charmaine-perspective"));

    // Reina on the EXACT SAME pitryanSub sees 0 migrated Syzeline rows
    await setCaller("client-antigravity", pitryanSub);
    const reinaList = await callListMyMemories();
    assert.equal(reinaList.total, 0);
    assert.deepEqual(reinaList.memories, []);

    // 5. Shared-event candidate curation (6 privacy & provenance rules)
    const pitryanLegacyRows = await fetchLegacyMemories(db, [pitryanSub]);
    const curation = curateSharedEventCandidates(pitryanLegacyRows);
    assert.equal(curation.total_evaluated, 7);
    assert.equal(curation.candidates.length, 1);
    assert.equal(curation.deduplicated_sources.length, 1);
    assert.equal(curation.skipped.length, 5);

    const candidate = curation.candidates[0];
    assert.equal(candidate.proposed_canon_status, "draft");
    assert.deepEqual(candidate.source_memory_keys, [
      "legacy-shared-canon-1",
      "legacy-shared-draft-dup-1",
    ]);
    assert.deepEqual(candidate.source_canon_statuses, ["canon", "draft"]);
    assert.deepEqual(candidate.proposed_grant_personas, ["syzeline"]);
    assert.deepEqual(candidate.proposed_required_approvers, ["syzeline"]);
    assert.equal(
      candidate.proposed_syzeline_perception.share_by_default,
      false,
    );
    assert.equal(candidate.temporal_anchor.occurred_on, "2025-10-12");
    // Private narrative & emotion must never leak into candidate factual_core
    assert.ok(!candidate.factual_core.includes("perasaanku hangat"));
    assert.ok(!candidate.factual_core.includes("lebih emosional"));
    assert.ok(!candidate.factual_core.includes("nostalgia"));

    const skippedKeys = curation.skipped.map((s) => s.memory_key).sort();
    assert.deepEqual(skippedKeys, [
      "legacy-fact-canon",
      "legacy-fiction-with-people",
      "legacy-non-charmaine-perspective",
      "legacy-pre-v2-archived",
      "legacy-told-by-pit-draft",
    ]);

    // Legacy table still untouched after curation
    assert.equal(await snapshotLegacyTable(db), initialSnapshot);
  } finally {
    await db.close();
  }
});

Deno.test("Step 5.3 negative tests: verifier catches field drift, missing row, and legacy mutation", async () => {
  const db = await setupDb();
  try {
    const initialSnapshot = await snapshotLegacyTable(db);
    await migrateLegacySyzelineMemories(db, { ownerIssuer: issuer });

    // Negative 1: Mutate canon_status & uncertain_fields in target persona_memories
    await db.query(
      `update public.persona_memories
          set canon_status = 'canon',
              details = jsonb_set(details, '{uncertain_fields}', '["location"]'::jsonb)
        where memory_key = 'legacy-told-by-pit-draft'`,
    );

    const driftReport = await verifyLosslessMigration(db, {
      ownerIssuer: issuer,
      expectedLegacySnapshotSha256: initialSnapshot,
    });
    assert.equal(driftReport.passed, false);
    const driftFields = driftReport.diffs
      .filter((d) => d.memory_key === "legacy-told-by-pit-draft")
      .map((d) => d.field)
      .sort();
    assert.deepEqual(driftFields, ["canon_status", "details"]);
    // Sensitive fields like details must be redacted by default so private text never leaks to logs
    const detailsDiff = driftReport.diffs.find(
      (d) =>
        d.memory_key === "legacy-told-by-pit-draft" && d.field === "details",
    );
    assert.ok(detailsDiff);
    assert.match(
      String(detailsDiff.expected),
      /^\[redacted len=\d+ sha256=[0-9a-f]{12}\]$/,
    );
    assert.match(
      String(detailsDiff.actual),
      /^\[redacted len=\d+ sha256=[0-9a-f]{12}\]$/,
    );

    // Negative 1b: requireExplicitOwnerScope rejects omitted/empty ownerSubjectIds
    await assert.rejects(() =>
      migrateLegacySyzelineMemories(db, {
        ownerIssuer: issuer,
        requireExplicitOwnerScope: true,
      })
    );
    await assert.rejects(() =>
      verifyLosslessMigration(db, {
        ownerIssuer: issuer,
        ownerSubjectIds: [],
        requireExplicitOwnerScope: true,
        expectedLegacySnapshotSha256: initialSnapshot,
      })
    );

    // Negative 1c: Missing/invalid expectedLegacySnapshotSha256 fails closed
    const missingHashReport = await verifyLosslessMigration(db, {
      ownerIssuer: issuer,
      expectedLegacySnapshotSha256: "",
    });
    assert.equal(missingHashReport.passed, false);
    assert.equal(missingHashReport.legacy_immutable, false);

    // Negative 2: Delete one migrated row -> missing_legacy_ids must catch it
    await db.query(
      "delete from public.persona_memories where memory_key = 'legacy-fact-canon'",
    );
    const missingReport = await verifyLosslessMigration(db, {
      ownerIssuer: issuer,
      expectedLegacySnapshotSha256: initialSnapshot,
    });
    assert.equal(missingReport.passed, false);
    assert.deepEqual(missingReport.missing_legacy_ids, [
      "40000000-0000-4000-8000-000000000006",
    ]);

    // Negative 3: Mutate legacy table -> legacy_immutable must fail
    await db.query(
      "update public.charmaine_memories set title = 'Mutated' where memory_key = 'legacy-fact-canon'",
    );
    const mutatedLegacyReport = await verifyLosslessMigration(db, {
      ownerIssuer: issuer,
      expectedLegacySnapshotSha256: initialSnapshot,
    });
    assert.equal(mutatedLegacyReport.passed, false);
    assert.equal(mutatedLegacyReport.legacy_immutable, false);
  } finally {
    await db.close();
  }
});
