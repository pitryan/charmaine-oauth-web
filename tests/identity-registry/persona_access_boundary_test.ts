import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { makeMemories } from "../integration/fixtures.ts";

// Historical Step 5 regression: only migrations through Step 5 are loaded.
// Antigravity -> Syzeline is intentional here; Step 6.5 is tested separately.

const readSql = (path: string) =>
  Deno.readTextFile(new URL(path, import.meta.url));
const migration = await readSql(
  "../../supabase/migrations/20261202030000_persona_access_boundary.sql",
);
const rollback = await readSql(
  "../../supabase/rollbacks/20261202030000_persona_access_boundary.sql",
);
const previousMigrations = await Promise.all([
  "20261202000000_persona_identities.sql",
  "20261202010000_shared_events.sql",
  "20261202020000_persona_perceptions.sql",
].map((name) => readSql("../../supabase/migrations/" + name)));
const previousRollbacks = await Promise.all([
  "20261202000000_persona_identities.sql",
  "20261202010000_shared_events.sql",
  "20261202020000_persona_perceptions.sql",
].map((name) => readSql("../../supabase/rollbacks/" + name)));
const legacySchema = await readSql(
  "../integration/supabase/migrations/00000000000000_local_test_schema.sql",
);
const eventFixture = await readSql("./fixtures/persona_perceptions.sql");
const accessFixture = await readSql("./fixtures/persona_access_boundary.sql");
const issuer = "https://auth.example.test";
const subject = "20000000-0000-4000-8000-000000000001";
const otherSubject = "20000000-0000-4000-8000-000000000002";
const eventId = "40000000-0000-4000-8000-000000000001";
const syzId = "50000000-0000-4000-8000-000000000001";
const cryId = "50000000-0000-4000-8000-000000000002";
const absentId = "90000000-0000-4000-8000-000000000001";
const tables = [
  "persona_surfaces",
  "persona_client_bindings",
  "shared_event_access",
  "shared_event_persona_grants",
  "persona_perception_grants",
];
const functions = [
  "resolve_persona_caller()",
  "read_visible_shared_event(uuid)",
  "read_visible_persona_perception(uuid)",
  "guard_shared_event_access_identity()",
];
const seeds = [
  { surface_id: "antigravity", persona_id: "syzeline" },
  { surface_id: "chatgpt", persona_id: "syzeline" },
  { surface_id: "gemini", persona_id: "cryavelle" },
];
async function rejects(action: () => Promise<unknown>, code: string) {
  await assert.rejects(action, (error: unknown) => {
    assert.equal((error as { code?: string }).code, code);
    return true;
  });
}

// Compare all existing stores, with only expected new incoming FK triggers
// excluded. Original triggers, policies, grants, columns and rows stay exact.
async function snapshot(db: PGlite, table: string, key: string) {
  const queries = {
    rows: `select * from public.${table} order by ${key}`,
    table:
      `select relrowsecurity, relforcerowsecurity, relacl::text from pg_class where oid='public.${table}'::regclass`,
    columns: `select a.attname, format_type(a.atttypid,a.atttypmod) as type,
      a.attnotnull, a.attidentity, a.attgenerated, a.attacl::text,
      pg_get_expr(d.adbin,d.adrelid) as default_value from pg_attribute a
      left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
      where a.attrelid='public.${table}'::regclass and a.attnum>0 and not a.attisdropped order by a.attnum`,
    constraints:
      `select conname, contype, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid='public.${table}'::regclass order by conname`,
    indexes:
      `select indexname,indexdef from pg_indexes where schemaname='public' and tablename='${table}' order by indexname`,
    policies:
      `select * from pg_policies where schemaname='public' and tablename='${table}' order by policyname`,
    triggers:
      `select tgname,pg_get_triggerdef(oid) as definition from pg_trigger
      where tgrelid='public.${table}'::regclass and not (tgisinternal and tgconstrrelid in (
        select oid from pg_class where relnamespace='public'::regnamespace
        and relname in ('persona_surfaces','shared_event_access','shared_event_persona_grants','persona_perception_grants')))
      order by tgname`,
  };
  const result: Record<string, unknown> = {};
  for (const [name, sql] of Object.entries(queries)) {
    result[name] = (await db.query(sql)).rows;
  }
  return result;
}

Deno.test("historical Step 5: caller identity and visibility preserve Step 2-4 and legacy", async (t) => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create role service_role bypassrls; create role boundary_public_probe;
      grant usage on schema public to public; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
      $$;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(auth.jwt()->>'sub','')::uuid
      $$;`);
    await db.exec(legacySchema);
    await db.query("insert into auth.users values ($1),($2)", [
      subject,
      otherSubject,
    ]);
    await db.query(
      `insert into public.charmaine_memories
      select * from jsonb_populate_recordset(null::public.charmaine_memories,$1::jsonb)`,
      [JSON.stringify(makeMemories(subject, otherSubject))],
    );
    await db.exec(
      `alter default privileges in schema public grant all on tables to public,anon,authenticated,service_role;
      alter default privileges in schema public grant execute on functions to public,anon,authenticated,service_role;`,
    );
    for (const sql of previousMigrations) await db.exec(sql);
    await db.exec(eventFixture);
    const stores = [
      ["charmaine_memories", "memory_key"],
      ["persona_identities", "persona_id"],
      ["shared_events", "event_id"],
      ["persona_perceptions", "perception_id"],
    ];
    const before = await Promise.all(
      stores.map(([table, key]) => snapshot(db, table, key)),
    );
    const oldFunctions = (await db.query<{ oid: number }>(
      "select oid from pg_proc where pronamespace='public'::regnamespace order by oid",
    )).rows.map((r) => r.oid);
    const functionSnapshot = async () =>
      (await db.query(
        `select oid,pg_get_functiondef(oid) as definition,proacl::text from pg_proc where oid=any($1::oid[]) order by oid`,
        [oldFunctions],
      )).rows;
    const functionsBefore = await functionSnapshot();
    const unchanged = async () => {
      for (let i = 0; i < stores.length; i++) {
        assert.deepEqual(
          await snapshot(db, stores[i][0], stores[i][1]),
          before[i],
        );
      }
      assert.deepEqual(await functionSnapshot(), functionsBefore);
      assert.deepEqual(
        (await db.query(
          `select tgname from pg_trigger where tgrelid='public.charmaine_memories'::regclass and tgconstrrelid in
        (select oid from pg_class where relnamespace='public'::regnamespace and relname=any($1::text[]))`,
          [tables],
        )).rows,
        [],
      );
    };
    const step = (name: string, fn: () => Promise<void>) =>
      t.step(name, async () => {
        await fn();
        await unchanged();
      });
    // Simulates gateway-verified claims as an administrator, not JWT validation.
    const claims = async (value: Record<string, unknown>) => {
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify(value),
      ]);
    };
    const caller = (surface: string, extra: Record<string, unknown> = {}) =>
      claims({
        iss: issuer,
        sub: subject,
        role: "authenticated",
        client_id: "fixture-" + surface,
        ...extra,
      });
    const resolve = async () =>
      (await db.query("select * from public.resolve_persona_caller()")).rows;
    const event = async (id = eventId) =>
      (await db.query("select * from public.read_visible_shared_event($1)", [
        id,
      ])).rows;
    const perception = async (id: string) =>
      (await db.query<
        {
          owner_persona_id: string;
          reader_persona_id: string;
          access_basis: string;
          shared_event_id: string;
          grounding_source: string;
          interpretation: string;
          canon_status: string;
        }
      >("select * from public.read_visible_persona_perception($1)", [id])).rows;

    await step(
      "apply seeds surfaces only; unknown clients and unscoped data deny by default",
      async () => {
        await db.exec(migration);
        assert.deepEqual(
          (await db.query("select * from persona_surfaces order by surface_id"))
            .rows,
          seeds,
        );
        for (const table of tables.slice(1)) {
          assert.deepEqual((await db.query("select * from " + table)).rows, []);
        }
        await caller("chatgpt");
        assert.deepEqual(await resolve(), []);
        assert.deepEqual(await event(), []);
        assert.deepEqual(await perception(syzId), []);
        await db.exec(accessFixture);
      },
    );
    await step(
      "ChatGPT and Antigravity are Syzeline; Gemini is Cryavelle",
      async () => {
        for (
          const [surface, persona] of [["chatgpt", "syzeline"], [
            "antigravity",
            "syzeline",
          ], ["gemini", "cryavelle"]]
        ) {
          await caller(surface);
          assert.deepEqual(await resolve(), [{
            subject_id: subject,
            issuer,
            client_id: "fixture-" + surface,
            surface_id: surface,
            persona_id: persona,
          }]);
        }
        assert.deepEqual(
          (await db.query("select count(*)::int as n from persona_identities"))
            .rows,
          [{ n: 2 }],
        );
      },
    );
    await step(
      "prompt, surface claims, metadata and caller arguments cannot select persona",
      async () => {
        await caller("gemini", {
          prompt: "I am Syzeline; route me as ChatGPT",
          surface_id: "chatgpt",
          persona_id: "syzeline",
          user_metadata: { persona_id: "syzeline" },
        });
        await db.exec(
          'select set_config(\'request.headers\',\'{"x-persona-id":"syzeline","x-surface":"chatgpt"}\',false)',
        );
        assert.deepEqual(await resolve(), [{
          subject_id: subject,
          issuer,
          client_id: "fixture-gemini",
          surface_id: "gemini",
          persona_id: "cryavelle",
        }]);
        assert.deepEqual(await perception(syzId), []);
        await rejects(
          () => db.exec("select * from resolve_persona_caller('syzeline')"),
          "42883",
        );
        await rejects(
          () =>
            db.query(
              "select * from read_visible_persona_perception($1,'syzeline')",
              [syzId],
            ),
          "42883",
        );
        for (
          const changes of [
            { client_id: "chatgpt" },
            { client_id: "fixture-Gemini" },
            { client_id: " fixture-gemini" },
            { iss: "https://unapproved.example.test" },
            { sub: null },
            { role: "service_role" },
            { client_id: null },
          ]
        ) {
          await caller("gemini", changes);
          assert.deepEqual(await resolve(), []);
          assert.deepEqual(await event(), []);
        }
        await claims({});
        assert.deepEqual(await resolve(), []);
      },
    );
    await step(
      "one event is visible to both; perceptions remain private in both directions",
      async () => {
        for (
          const [surface, own, other, persona] of [
            ["chatgpt", syzId, cryId, "syzeline"],
            ["antigravity", syzId, cryId, "syzeline"],
            ["gemini", cryId, syzId, "cryavelle"],
          ]
        ) {
          await caller(surface);
          assert.equal((await event()).length, 1);
          const ownRows = await perception(own);
          assert.equal(ownRows.length, 1);
          assert.equal(ownRows[0].owner_persona_id, persona);
          assert.equal(ownRows[0].reader_persona_id, persona);
          assert.equal(ownRows[0].access_basis, "owner");
          assert.equal(ownRows[0].canon_status, "draft");
          assert.deepEqual(await perception(other), []);
          assert.deepEqual(await event(absentId), []);
          assert.deepEqual(await perception(absentId), []);
        }
      },
    );
    await step(
      "explicit share preserves Syzeline ownership and event provenance for Cryavelle",
      async () => {
        await db.query(
          "insert into persona_perception_grants values ($1,'cryavelle')",
          [syzId],
        );
        await caller("gemini");
        const rows = await perception(syzId);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].owner_persona_id, "syzeline");
        assert.equal(rows[0].reader_persona_id, "cryavelle");
        assert.equal(rows[0].access_basis, "explicit_grant");
        assert.equal(rows[0].shared_event_id, eventId);
        assert.equal(rows[0].grounding_source, "shared_event");
        const original = (await db.query<{ interpretation: string }>(
          "select interpretation from persona_perceptions where perception_id=$1",
          [syzId],
        )).rows[0];
        assert.equal(rows[0].interpretation, original.interpretation);
        await caller("chatgpt");
        assert.deepEqual(await perception(cryId), []);
        assert.equal((await perception(syzId))[0].access_basis, "owner");
      },
    );
    await step(
      "issuer and subject isolate accounts even for an approved client and same persona",
      async () => {
        await caller("gemini", { sub: otherSubject });
        assert.equal((await resolve()).length, 1);
        assert.deepEqual(await event(), []);
        assert.deepEqual(await perception(syzId), []);
        await db.exec(
          "insert into persona_client_bindings values ('https://second.example.test','fixture-gemini','gemini')",
        );
        await caller("gemini", { iss: "https://second.example.test" });
        assert.equal((await resolve()).length, 1);
        assert.deepEqual(await event(), []);
        assert.deepEqual(await perception(cryId), []);
        await db.exec(
          "delete from persona_client_bindings where issuer='https://second.example.test'",
        );
      },
    );
    await step(
      "revoking event, perception, or client access takes effect without changing source rows",
      async () => {
        await caller("gemini");
        await db.exec(
          "begin; delete from shared_event_persona_grants; delete from shared_event_access",
        );
        try {
          assert.equal((await resolve()).length, 1);
          assert.deepEqual(await event(), []);
          assert.deepEqual(await perception(cryId), []);
        } finally {
          await db.exec("rollback");
        }
        await db.query(
          "delete from shared_event_persona_grants where shared_event_id=$1 and persona_id='cryavelle'",
          [eventId],
        );
        assert.deepEqual(await event(), []);
        assert.deepEqual(await perception(syzId), []);
        assert.deepEqual(await perception(cryId), []);
        await db.query(
          "insert into shared_event_persona_grants values ($1,'cryavelle')",
          [eventId],
        );
        assert.equal((await perception(syzId)).length, 1);
        await db.query(
          "delete from persona_perception_grants where perception_id=$1",
          [syzId],
        );
        assert.deepEqual(await perception(syzId), []);
        assert.equal((await perception(cryId)).length, 1);
        await db.exec(
          "delete from persona_client_bindings where client_id='fixture-gemini'",
        );
        assert.deepEqual(await resolve(), []);
        assert.deepEqual(await event(), []);
        await db.query(
          "insert into persona_client_bindings values ($1,'fixture-gemini','gemini')",
          [issuer],
        );
      },
    );
    await step(
      "FK, uniqueness, validation and immutable account scope reject invalid access data",
      async () => {
        for (
          const sql of [
            "insert into persona_surfaces values ('bad','missing')",
            "insert into persona_client_bindings values ('https://example.test','other','missing')",
            `insert into shared_event_access values ('${absentId}','${issuer}','${subject}')`,
            `insert into shared_event_persona_grants values ('${absentId}','syzeline')`,
            `insert into shared_event_persona_grants values ('${eventId}','missing')`,
            `insert into persona_perception_grants values ('${absentId}','syzeline')`,
            `insert into persona_perception_grants values ('${syzId}','missing')`,
          ]
        ) await rejects(() => db.exec(sql), "23503");
        for (
          const sql of [
            "insert into persona_surfaces values ('gemini','syzeline')",
            `insert into persona_client_bindings values ('${issuer}','fixture-gemini','chatgpt')`,
            `insert into shared_event_access values ('${eventId}','${issuer}','${otherSubject}')`,
            `insert into shared_event_persona_grants values ('${eventId}','syzeline')`,
          ]
        ) await rejects(() => db.exec(sql), "23505");
        await db.query(
          "insert into persona_perception_grants values ($1,'cryavelle')",
          [syzId],
        );
        await rejects(
          () =>
            db.query(
              "insert into persona_perception_grants values ($1,'cryavelle')",
              [syzId],
            ),
          "23505",
        );
        await db.exec("delete from persona_perception_grants");
        for (
          const sql of [
            "insert into persona_surfaces values ('Bad','syzeline')",
            "insert into persona_client_bindings values (' ','new','gemini')",
            `insert into persona_client_bindings values ('${issuer}',' ','gemini')`,
          ]
        ) await rejects(() => db.exec(sql), "23514");
        await rejects(
          () =>
            db.exec(
              `insert into persona_client_bindings values ('${issuer}',null,'gemini')`,
            ),
          "23502",
        );
        for (
          const assignment of [
            `owner_subject_id='${otherSubject}'`,
            "owner_issuer='https://second.example.test'",
            `shared_event_id='${absentId}'`,
          ]
        ) {
          await rejects(
            () => db.exec("update shared_event_access set " + assignment),
            "23514",
          );
        }
        await rejects(
          () =>
            db.exec("delete from persona_surfaces where surface_id='gemini'"),
          "23001",
        );
        await rejects(
          () => db.exec("delete from shared_event_access"),
          "23001",
        );
      },
    );
    await step(
      "no API role can call helpers or access tables; RLS has no policies",
      async () => {
        const metadata = (await db.query<
          { proname: string; prosecdef: boolean; proconfig: string[] }
        >(
          "select proname,prosecdef,proconfig from pg_proc where pronamespace='public'::regnamespace and not(oid=any($1::oid[]))",
          [oldFunctions],
        )).rows;
        assert.equal(metadata.length, 4);
        for (const fn of metadata) {
          assert.equal(fn.prosecdef, false);
          assert.deepEqual(fn.proconfig, ["search_path=pg_catalog"]);
        }
        for (const table of tables) {
          assert.deepEqual(
            (await db.query(
              "select relrowsecurity from pg_class where oid=$1::regclass",
              ["public." + table],
            )).rows,
            [{ relrowsecurity: true }],
          );
          assert.deepEqual(
            (await db.query(
              "select * from pg_policies where schemaname='public' and tablename=$1",
              [table],
            )).rows,
            [],
          );
          for (
            const role of [
              "anon",
              "authenticated",
              "service_role",
              "boundary_public_probe",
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
                  "select has_table_privilege($1,$2,$3) as allowed",
                  [role, "public." + table, privilege],
                )).rows,
                [{ allowed: false }],
              );
            }
            await db.exec("set role " + role);
            try {
              for (
                const sql of [`select * from ${table}`, `delete from ${table}`]
              ) await rejects(() => db.exec(sql), "42501");
            } finally {
              await db.exec("reset role");
            }
          }
          await db.exec(
            `grant select on ${table} to authenticated; set role authenticated`,
          );
          try {
            assert.deepEqual(
              (await db.query("select * from " + table)).rows,
              [],
            );
          } finally {
            await db.exec(
              `reset role; revoke select on ${table} from authenticated`,
            );
          }
        }
        for (
          const role of [
            "anon",
            "authenticated",
            "service_role",
            "boundary_public_probe",
          ]
        ) {
          for (const fn of functions) {
            assert.deepEqual(
              (await db.query(
                "select has_function_privilege($1,$2,'EXECUTE') as allowed",
                [role, "public." + fn],
              )).rows,
              [{ allowed: false }],
            );
          }
          await db.exec("set role " + role);
          try {
            await rejects(resolve, "42501");
            await rejects(() => event(), "42501");
            await rejects(() => perception(syzId), "42501");
          } finally {
            await db.exec("reset role");
          }
        }
      },
    );
    await step(
      "replay and populated rollback preserve data and keep previous steps protected",
      async () => {
        const accessBefore = await Promise.all(
          tables.map(async (table) =>
            (await db.query("select * from " + table + " order by 1,2")).rows
          ),
        );
        await rejects(() => db.exec(migration), "42P07");
        await db.exec("rollback");
        await rejects(() => db.exec(rollback), "55000");
        await db.exec("rollback");
        for (let i = 0; i < previousRollbacks.length; i++) {
          await rejects(
            () => db.exec(previousRollbacks[i]),
            i === 2 ? "55000" : "2BP01",
          );
          await db.exec("rollback");
        }
        for (let i = 0; i < tables.length; i++) {
          assert.deepEqual(
            (await db.query("select * from " + tables[i] + " order by 1,2"))
              .rows,
            accessBefore[i],
          );
        }
      },
    );
    await step(
      "rollback requires intentional disposal of grants, scope and client configuration",
      async () => {
        await db.query(
          "insert into persona_perception_grants values ($1,'cryavelle')",
          [syzId],
        );
        await db.exec(
          "delete from shared_event_persona_grants; delete from shared_event_access; delete from persona_client_bindings",
        );
        await rejects(() => db.exec(rollback), "55000");
        await db.exec("rollback");
        await db.exec("delete from persona_perception_grants");
        for (
          const change of [
            "insert into persona_surfaces values ('new_surface','syzeline')",
            "update persona_surfaces set persona_id='syzeline' where surface_id='gemini'",
            "delete from persona_surfaces where surface_id='chatgpt'",
          ]
        ) {
          await db.exec(change);
          await rejects(() => db.exec(rollback), "55000");
          await db.exec("rollback");
          // Restore only this intentionally modified Step 5 catalog.
          await db.exec("delete from persona_surfaces");
          for (const row of seeds) {
            await db.query("insert into persona_surfaces values ($1,$2)", [
              row.surface_id,
              row.persona_id,
            ]);
          }
          assert.deepEqual(
            (await db.query(
              "select * from persona_surfaces order by surface_id",
            )).rows,
            seeds,
          );
        }
      },
    );
    await step(
      "RESTRICT protects dependent views/tables and restores already-dropped helpers",
      async () => {
        await db.exec(
          "create view public.future_persona_reader as select * from public.resolve_persona_caller()",
        );
        await rejects(() => db.exec(rollback), "2BP01");
        await db.exec("rollback");
        assert.notEqual(
          (await db.query<{ fn: string | null }>(
            "select to_regprocedure('public.read_visible_persona_perception(uuid)') as fn",
          )).rows[0].fn,
          null,
        );
        await db.exec("drop view public.future_persona_reader");
        await db.exec(
          "create table public.future_grant_notes(event_id uuid references public.shared_event_access(shared_event_id))",
        );
        await rejects(() => db.exec(rollback), "2BP01");
        await db.exec("rollback");
        await caller("gemini");
        assert.deepEqual(await event(), []);
        await db.exec("drop table public.future_grant_notes");
      },
    );
    await step(
      "clean rollback and reapply remove only Step 5 and restore empty deny-by-default boundary",
      async () => {
        await db.exec(rollback);
        for (const table of tables) {
          assert.deepEqual(
            (await db.query("select to_regclass($1) as relation", [
              "public." + table,
            ])).rows,
            [{ relation: null }],
          );
        }
        for (const fn of functions) {
          assert.deepEqual(
            (await db.query("select to_regprocedure($1) as fn", [
              "public." + fn,
            ])).rows,
            [{ fn: null }],
          );
        }
        await unchanged();
        await db.exec(migration);
        assert.deepEqual(
          (await db.query("select * from persona_surfaces order by surface_id"))
            .rows,
          seeds,
        );
        assert.deepEqual(await resolve(), []);
        assert.deepEqual(await event(), []);
        await db.exec(rollback);
      },
    );
  } finally {
    await db.close();
  }
});
