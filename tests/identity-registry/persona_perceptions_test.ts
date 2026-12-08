import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { makeMemories } from "../integration/fixtures.ts";

const readSql = (path: string) =>
  Deno.readTextFile(new URL(path, import.meta.url));
const identityMigration = await readSql(
  "../../supabase/migrations/20261202000000_persona_identities.sql",
);
const identityRollback = await readSql(
  "../../supabase/rollbacks/20261202000000_persona_identities.sql",
);
const eventMigration = await readSql(
  "../../supabase/migrations/20261202010000_shared_events.sql",
);
const eventRollback = await readSql(
  "../../supabase/rollbacks/20261202010000_shared_events.sql",
);
const migration = await readSql(
  "../../supabase/migrations/20261202020000_persona_perceptions.sql",
);
const rollback = await readSql(
  "../../supabase/rollbacks/20261202020000_persona_perceptions.sql",
);
const legacySchema = await readSql(
  "../integration/supabase/migrations/00000000000000_local_test_schema.sql",
);
const fixture = await readSql("./fixtures/persona_perceptions.sql");

const ownerA = "20000000-0000-4000-8000-000000000001";
const ownerB = "20000000-0000-4000-8000-000000000002";
const priorEventId = "40000000-0000-4000-8000-000000000099";
const missingEventId = "40000000-0000-4000-8000-000000000098";
const fixtureEventId = "40000000-0000-4000-8000-000000000001";
const fixtureCryId = "50000000-0000-4000-8000-000000000002";

async function expectSqlError(action: () => Promise<unknown>, code: string) {
  await assert.rejects(action, (error: unknown) => {
    assert.equal((error as { code?: string }).code, code);
    return true;
  });
}

// Compare original tables, including their stored data and security metadata.
// The new incoming FKs add PostgreSQL internal triggers to their parent tables;
// compare those separately, without allowing changes to any original trigger.
async function tableSnapshot(db: PGlite, table: string, key: string) {
  const queries = {
    rows: `select * from public.${table} order by ${key}`,
    table: `select relrowsecurity, relforcerowsecurity, relacl::text
      from pg_class where oid = 'public.${table}'::regclass`,
    columns: `select a.attname, format_type(a.atttypid, a.atttypmod) as type,
      a.attnotnull, a.attidentity, a.attgenerated, a.attacl::text,
      pg_get_expr(d.adbin, d.adrelid) as default_value
      from pg_attribute a left join pg_attrdef d
        on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attrelid = 'public.${table}'::regclass
        and a.attnum > 0 and not a.attisdropped order by a.attnum`,
    constraints:
      `select conname, contype, pg_get_constraintdef(oid) as definition
      from pg_constraint where conrelid = 'public.${table}'::regclass
      order by conname`,
    indexes: `select indexname, indexdef from pg_indexes
      where schemaname = 'public' and tablename = '${table}' order by indexname`,
    policies: `select * from pg_policies
      where schemaname = 'public' and tablename = '${table}' order by policyname`,
    triggers: `select tgname, pg_get_triggerdef(oid) as definition
      from pg_trigger where tgrelid = 'public.${table}'::regclass
      and not (tgisinternal and tgconstrrelid =
        coalesce(to_regclass('public.persona_perceptions')::oid, 0::oid)) order by tgname`,
  };
  const result: Record<string, unknown> = {};
  for (const [name, query] of Object.entries(queries)) {
    result[name] = (await db.query(query)).rows;
  }
  return result;
}

async function perceptions(db: PGlite) {
  return (await db.query(
    "select * from public.persona_perceptions order by perception_id",
  )).rows;
}

Deno.test("persona perceptions preserve sources and keep persona attribution explicit", async (t) => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create role perception_public_probe;
      grant usage on schema public to public;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
      $$;
    `);
    await db.exec(legacySchema);
    await db.query("insert into auth.users values ($1), ($2)", [
      ownerA,
      ownerB,
    ]);
    await db.query(
      `insert into public.charmaine_memories
       select * from jsonb_populate_recordset(null::public.charmaine_memories, $1::jsonb)`,
      [JSON.stringify(makeMemories(ownerA, ownerB))],
    );
    // Deliberately broad inherited privileges must not leak through Step 4.
    await db.exec(`alter default privileges in schema public
      grant all on tables to public, anon, authenticated, service_role;
      alter default privileges in schema public
      grant execute on functions to public, anon, authenticated, service_role`);
    await db.exec(identityMigration);
    await db.exec(eventMigration);
    await db.query(
      `insert into public.shared_events(event_id, factual_core, canon_status)
       values ($1, 'Preexisting synthetic event', 'canon')`,
      [priorEventId],
    );
    const legacyBefore = await tableSnapshot(
      db,
      "charmaine_memories",
      "memory_key",
    );
    const identitiesBefore = await tableSnapshot(
      db,
      "persona_identities",
      "persona_id",
    );
    const eventsBefore = await tableSnapshot(db, "shared_events", "event_id");
    const originalFunctions = (await db.query<{ oid: number }>(
      "select oid from pg_proc where pronamespace = 'public'::regnamespace order by oid",
    )).rows.map((row) => row.oid);
    const functionSnapshot = async () =>
      (await db.query(
        `select oid, proname, pg_get_functiondef(oid) as definition, proacl::text
         from pg_proc where oid = any($1::oid[]) order by oid`,
        [originalFunctions],
      )).rows;
    const functionsBefore = await functionSnapshot();
    const unchanged = async () => {
      assert.deepEqual(
        await tableSnapshot(db, "charmaine_memories", "memory_key"),
        legacyBefore,
      );
      assert.deepEqual(
        await tableSnapshot(db, "persona_identities", "persona_id"),
        identitiesBefore,
      );
      assert.deepEqual(
        await tableSnapshot(db, "shared_events", "event_id"),
        eventsBefore,
      );
      assert.deepEqual(await functionSnapshot(), functionsBefore);
      // There must never be an incoming Step 4 FK or other trigger on legacy.
      assert.deepEqual(
        (await db.query(`select tgname from pg_trigger
        where tgrelid = 'public.charmaine_memories'::regclass
          and tgconstrrelid = to_regclass('public.persona_perceptions')`)).rows,
        [],
      );
    };

    await t.step(
      "migration creates empty storage and leaves all original stores intact",
      async () => {
        await db.exec(migration);
        assert.deepEqual(await perceptions(db), []);
        await unchanged();
        assert.deepEqual(
          (await db.query(`select relrowsecurity from pg_class
        where oid = 'public.persona_perceptions'::regclass`)).rows,
          [{ relrowsecurity: true }],
        );
        assert.deepEqual(
          (await db.query(`select policyname from pg_policies
        where schemaname = 'public' and tablename = 'persona_perceptions'`))
            .rows,
          [],
        );
        assert.deepEqual(
          (await db.query(
            `select proname, prosecdef from pg_proc
        where pronamespace = 'public'::regnamespace and not (oid = any($1::oid[]))
        order by proname`,
            [originalFunctions],
          )).rows,
          [
            { proname: "guard_persona_perception_identity", prosecdef: false },
          ],
        );
        assert.deepEqual(
          (await db.query(`select confrelid::regclass::text as parent,
        confdeltype, confupdtype from pg_constraint
        where conrelid = 'public.persona_perceptions'::regclass and contype = 'f'
        order by parent`)).rows,
          [
            {
              parent: "persona_identities",
              confdeltype: "r",
              confupdtype: "r",
            },
            { parent: "shared_events", confdeltype: "r", confupdtype: "r" },
          ],
        );
      },
    );

    await t.step(
      "fixture presents one event with two different explicitly attributed perceptions",
      async () => {
        await db.exec(fixture);
        const events = (await db.query<{ event_id: string }>(
          "select * from public.shared_events order by event_id",
        )).rows;
        assert.equal(events.length, 2);
        assert.deepEqual(
          events.filter((row) => row.event_id === priorEventId),
          eventsBefore.rows,
        );
        // The fixture adds exactly one event; subsequent perception work must
        // leave this entire snapshot unchanged, including its draft status.
        eventsBefore.rows = events;
        const { rows } = await db.query<{
          event_id: string;
          event_status: string;
          occurred_on: string;
          location: string;
          factual_core: string;
          persona_id: string;
          interpretation: string;
          canon_status: string;
        }>(
          `select e.event_id, e.canon_status as event_status,
        e.occurred_on::text, e.location, e.factual_core,
        p.persona_id, p.interpretation, p.canon_status
        from public.shared_events e join public.persona_perceptions p
          on p.shared_event_id = e.event_id
        where e.event_id = $1 order by p.persona_id`,
          [fixtureEventId],
        );
        assert.equal(rows.length, 2);
        assert.deepEqual(rows.map((row) => row.persona_id), [
          "cryavelle",
          "syzeline",
        ]);
        assert.notEqual(rows[0].interpretation, rows[1].interpretation);
        assert.equal(rows[0].factual_core, rows[1].factual_core);
        for (const row of rows) {
          assert.equal(row.event_id, fixtureEventId);
          assert.equal(row.occurred_on, "2026-11-29");
          assert.equal(row.location, "Electronic City SCBD");
          assert.equal(row.canon_status, "draft");
          assert.equal(row.event_status, "draft");
          assert.doesNotMatch(
            row.interpretation,
            /karakter|roleplay|original_fiction|canon cerita/i,
          );
        }
        await unchanged();
      },
    );

    await t.step(
      "draft default and deliberate edits or promotion never change the event or other persona",
      async () => {
        const inserted = (await db.query<
          { perception_id: string; canon_status: string; created_at: Date }
        >(
          `insert into public.persona_perceptions(shared_event_id, persona_id, interpretation)
         values ($1, 'syzeline', 'My interpretation of the reviewed event') returning *`,
          [priorEventId],
        )).rows[0];
        assert.match(inserted.perception_id, /^[0-9a-f-]{36}$/);
        assert.equal(inserted.canon_status, "draft");
        assert.ok(Number.isFinite(new Date(inserted.created_at).getTime()));
        const syzelineBefore = (await db.query(
          "select * from public.persona_perceptions where shared_event_id = $1 and persona_id = 'syzeline'",
          [fixtureEventId],
        )).rows;
        await db.query(
          "update public.persona_perceptions set canon_status = 'canon' where perception_id = $1",
          [fixtureCryId],
        );
        assert.deepEqual(
          (await db.query(
            "select * from public.persona_perceptions where shared_event_id = $1 and persona_id = 'syzeline'",
            [fixtureEventId],
          )).rows,
          syzelineBefore,
        );
        const cryBefore = (await db.query(
          "select * from public.persona_perceptions where perception_id = $1",
          [fixtureCryId],
        )).rows;
        // An explicit event promotion also leaves perception statuses alone.
        const beforeEventPromotion = await perceptions(db);
        await db.exec("begin");
        try {
          await db.query(
            "update public.shared_events set canon_status = 'canon' where event_id = $1",
            [fixtureEventId],
          );
          assert.deepEqual(await perceptions(db), beforeEventPromotion);
        } finally {
          await db.exec("rollback");
        }
        await db.query(
          "update public.persona_perceptions set interpretation = 'A revised personal interpretation' where perception_id = $1",
          [inserted.perception_id],
        );
        await db.query(
          "delete from public.persona_perceptions where perception_id = $1",
          [inserted.perception_id],
        );
        assert.deepEqual(
          (await db.query(
            "select * from public.persona_perceptions where perception_id = $1",
            [fixtureCryId],
          )).rows,
          cryBefore,
        );
        await unchanged();
      },
    );

    await t.step(
      "one pair remains unique across draft and canon and cannot be relabeled",
      async () => {
        const before = await perceptions(db);
        for (const status of ["draft", "canon"]) {
          await expectSqlError(() =>
            db.query(
              `insert into public.persona_perceptions(shared_event_id, persona_id, interpretation, canon_status)
           values ($1, 'cryavelle', 'Duplicate interpretation', $2)`,
              [fixtureEventId, status],
            ), "23505");
        }
        for (
          const assignment of [
            "persona_id = 'syzeline'",
            `shared_event_id = '${priorEventId}'`,
            "perception_id = gen_random_uuid()",
            "persona_id = null",
            "shared_event_id = null",
          ]
        ) {
          await expectSqlError(() =>
            db.query(
              `update public.persona_perceptions set ${assignment} where perception_id = $1`,
              [fixtureCryId],
            ), "23514");
        }
        // Setting an existing binding to itself is harmless and remains allowed.
        await db.exec(
          `update public.persona_perceptions set persona_id = persona_id,
        shared_event_id = shared_event_id, perception_id = perception_id`,
        );
        assert.deepEqual(await perceptions(db), before);
        await unchanged();
      },
    );

    await t.step(
      "rejects missing references nulls blank interpretations and invalid status",
      async () => {
        const before = await perceptions(db);
        for (
          const [eventId, personaId, code] of [
            [missingEventId, "cryavelle", "23503"],
            [priorEventId, "charmaine", "23503"],
            [priorEventId, "unknown_persona", "23503"],
            [null, "cryavelle", "23502"],
            [priorEventId, null, "23502"],
          ]
        ) {
          await expectSqlError(() =>
            db.query(
              `insert into public.persona_perceptions(shared_event_id, persona_id, interpretation)
           values ($1, $2, 'Invalid reference')`,
              [eventId, personaId],
            ), code!);
        }
        for (
          const interpretation of [
            "",
            " ",
            "\t\n",
            " Leading",
            "Trailing ",
            "x".repeat(10001),
          ]
        ) {
          await expectSqlError(() =>
            db.query(
              `insert into public.persona_perceptions(shared_event_id, persona_id, interpretation)
           values ($1, 'cryavelle', $2)`,
              [priorEventId, interpretation],
            ), "23514");
        }
        for (
          const [assignment, code] of [
            ["interpretation = null", "23502"],
            ["canon_status = null", "23502"],
            ["created_at = null", "23502"],
            ["canon_status = 'published'", "23514"],
          ]
        ) {
          await expectSqlError(
            () =>
              db.exec(`update public.persona_perceptions set ${assignment}`),
            code,
          );
        }
        await expectSqlError(() =>
          db.query(
            `insert into public.persona_perceptions(perception_id, shared_event_id, persona_id, interpretation)
         values (null, $1, 'cryavelle', 'Missing primary key')`,
            [priorEventId],
          ), "23502");
        assert.deepEqual(await perceptions(db), before);
        await unchanged();
      },
    );

    await t.step(
      "referenced identities and events cannot be deleted renamed or rolled back",
      async () => {
        const before = await perceptions(db);
        for (
          const sql of [
            `delete from public.shared_events where event_id = '${fixtureEventId}'`,
            `update public.shared_events set event_id = '${missingEventId}' where event_id = '${fixtureEventId}'`,
            "delete from public.persona_identities where persona_id = 'cryavelle'",
            "update public.persona_identities set persona_id = 'renamed_cryavelle' where persona_id = 'cryavelle'",
          ]
        ) await expectSqlError(() => db.exec(sql), "23001");
        await expectSqlError(() => db.exec(identityRollback), "2BP01");
        await db.exec("rollback");
        await expectSqlError(() => db.exec(eventRollback), "55000");
        await db.exec("rollback");
        assert.deepEqual(await perceptions(db), before);
        await unchanged();
      },
    );

    await t.step(
      "all API grants are revoked and RLS denies access even after accidental grants",
      async () => {
        const before = await perceptions(db);
        for (
          const role of [
            "anon",
            "authenticated",
            "service_role",
            "perception_public_probe",
          ]
        ) {
          for (
            const privilege of [
              "SELECT",
              "INSERT",
              "UPDATE",
              "DELETE",
              "TRUNCATE",
              "REFERENCES",
              "TRIGGER",
            ]
          ) {
            assert.deepEqual(
              (await db.query(
                "select has_table_privilege($1, 'public.persona_perceptions', $2) as allowed",
                [role, privilege],
              )).rows,
              [{ allowed: false }],
              `${role}: ${privilege}`,
            );
          }
          assert.deepEqual(
            (await db.query(
              "select has_function_privilege($1, 'public.guard_persona_perception_identity()', 'EXECUTE') as allowed",
              [role],
            )).rows,
            [{ allowed: false }],
          );
          await db.exec(`set role ${role}`);
          try {
            for (
              const sql of [
                "select * from public.persona_perceptions",
                `insert into public.persona_perceptions(shared_event_id, persona_id, interpretation) values ('${priorEventId}', 'cryavelle', 'Forbidden')`,
                "update public.persona_perceptions set canon_status = 'canon'",
                "delete from public.persona_perceptions",
              ]
            ) await expectSqlError(() => db.exec(sql), "42501");
          } finally {
            await db.exec("reset role");
          }
        }
        await db.exec(
          `grant select, insert, update, delete on public.persona_perceptions to authenticated;
        set role authenticated`,
        );
        try {
          assert.deepEqual(await perceptions(db), []);
          await expectSqlError(() =>
            db.query(
              `insert into public.persona_perceptions(shared_event_id, persona_id, interpretation)
           values ($1, 'cryavelle', 'Forbidden by RLS')`,
              [priorEventId],
            ), "42501");
          await db.exec(
            "update public.persona_perceptions set interpretation = 'Hidden'; delete from public.persona_perceptions",
          );
        } finally {
          await db.exec(`reset role;
          revoke select, insert, update, delete on public.persona_perceptions from authenticated`);
        }
        assert.deepEqual(await perceptions(db), before);
        await unchanged();
      },
    );

    await t.step(
      "duplicate apply and populated rollback fail without data loss",
      async () => {
        const before = await perceptions(db);
        await expectSqlError(() => db.exec(migration), "42P07");
        await db.exec("rollback");
        assert.deepEqual(await perceptions(db), before);
        await expectSqlError(() => db.exec(rollback), "55000");
        await db.exec("rollback");
        assert.deepEqual(await perceptions(db), before);
        await unchanged();
      },
    );

    await t.step(
      "empty rollback protects dependent tables and atomically protects helper dependencies",
      async () => {
        // Explicit disposal is permitted only here, in this in-memory test.
        await db.exec("delete from public.persona_perceptions");
        await db.exec(`create table public.future_perception_notes (
        perception_id uuid references public.persona_perceptions(perception_id))`);
        await expectSqlError(() => db.exec(rollback), "2BP01");
        await db.exec("rollback");
        assert.deepEqual(await perceptions(db), []);
        await unchanged();
        await db.exec("drop table public.future_perception_notes");
        await db.exec(`create table public.future_identity_guard (id uuid);
        create trigger future_identity_guard before update on public.future_identity_guard
        for each row execute function public.guard_persona_perception_identity()`);
        await expectSqlError(() => db.exec(rollback), "2BP01");
        await db.exec("rollback");
        // The table DROP precedes the helper DROP; transaction failure must
        // restore the perception table and its attribution guard as well.
        assert.deepEqual(await perceptions(db), []);
        assert.equal(
          (await db.query(`select tgname from pg_trigger
        where tgrelid = 'public.persona_perceptions'::regclass and not tgisinternal`))
            .rows.length,
          1,
        );
        await unchanged();
        await db.exec("drop table public.future_identity_guard");
      },
    );

    await t.step(
      "safe empty rollback removes only Step 4 and permits a fresh reapply",
      async () => {
        await db.exec(rollback);
        assert.deepEqual(
          (await db.query(`select
        to_regclass('public.persona_perceptions') as relation,
        to_regprocedure('public.guard_persona_perception_identity()') as guard`))
            .rows,
          [{ relation: null, guard: null }],
        );
        await unchanged();
        await db.exec(migration);
        assert.deepEqual(await perceptions(db), []);
        await unchanged();
        await db.exec(rollback);
        await unchanged();
      },
    );
  } finally {
    await db.close();
  }
});
