import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { makeMemories } from "../integration/fixtures.ts";

// Historical Step 6 regression before Reina registration/remapping.
// Current full-stack runtime expectations live in persona_runtime_test.ts.

const sql = (path: string) => Deno.readTextFile(new URL(path, import.meta.url));
const prior = await Promise.all([
  "20261202000000_persona_identities.sql",
  "20261202010000_shared_events.sql",
  "20261202020000_persona_perceptions.sql",
  "20261202030000_persona_access_boundary.sql",
].map((p) => sql("../../supabase/migrations/" + p)));
const migration = await sql(
  "../../supabase/migrations/20261202040000_persona_runtime_reads.sql",
);
const rollback = await sql(
  "../../supabase/rollbacks/20261202040000_persona_runtime_reads.sql",
);
const legacy = await sql(
  "../integration/supabase/migrations/00000000000000_local_test_schema.sql",
);
const fixture = await sql("./fixtures/persona_perceptions.sql");
const accessFixture = await sql("./fixtures/persona_access_boundary.sql");
const subject = "20000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
const eventId = "40000000-0000-4000-8000-000000000001";
const syzId = "50000000-0000-4000-8000-000000000001";
const cryId = "50000000-0000-4000-8000-000000000002";
const rpcs = [
  "runtime_persona_caller()",
  "runtime_read_shared_event(uuid)",
  "runtime_read_persona_perception(uuid)",
];
async function rejects(fn: () => Promise<unknown>, code: string) {
  await assert.rejects(fn, (e: unknown) => {
    assert.equal((e as { code: string }).code, code);
    return true;
  });
}
Deno.test("historical Step 6: runtime read RPCs enforce Step 5 without base-table access", async (t) => {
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
    for (const migration of prior) await db.exec(migration);
    await db.exec(fixture);
    await db.exec(accessFixture);
    const tables = (await db.query<{ relname: string }>(
      "select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' order by relname",
    )).rows.map((r) => r.relname);
    const fnIds = (await db.query<{ oid: number }>(
      "select oid from pg_proc where pronamespace='public'::regnamespace order by oid",
    )).rows.map((r) => r.oid);
    const snapshot = async () => {
      const rows: Record<string, unknown> = {};
      for (const table of tables) {
        rows[table] = (await db.query(
          `select to_jsonb(t) as row from public.${table} t order by to_jsonb(t)::text`,
        )).rows;
      }
      return {
        rows,
        tables: (await db.query(
          "select oid,relname,relacl::text,relrowsecurity,relforcerowsecurity from pg_class where relnamespace='public'::regnamespace order by oid",
        )).rows,
        columns: (await db.query(
          "select a.attrelid,a.attnum,a.attname,a.atttypid,a.attnotnull,a.attacl::text,pg_get_expr(d.adbin,d.adrelid) as default_value from pg_attribute a join pg_class c on c.oid=a.attrelid left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where c.relnamespace='public'::regnamespace and a.attnum>0 and not a.attisdropped order by a.attrelid,a.attnum",
        )).rows,
        constraints: (await db.query(
          "select oid,conname,pg_get_constraintdef(oid) as def from pg_constraint where connamespace='public'::regnamespace order by oid",
        )).rows,
        triggers: (await db.query(
          "select t.oid,t.tgname,pg_get_triggerdef(t.oid) as def from pg_trigger t join pg_class c on c.oid=t.tgrelid where c.relnamespace='public'::regnamespace order by t.oid",
        )).rows,
        policies: (await db.query(
          "select * from pg_policies where schemaname='public' order by tablename,policyname",
        )).rows,
        functions: (await db.query(
          "select oid,proacl::text,pg_get_functiondef(oid) as def from pg_proc where oid=any($1::oid[]) order by oid",
          [fnIds],
        )).rows,
      };
    };
    const before = await snapshot();
    const claim = async (
      surface = "gemini",
      extra: Record<string, unknown> = {},
    ) => {
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({
          iss: "https://auth.example.test",
          sub: subject,
          client_id: "fixture-" + surface,
          role: "authenticated",
          aud: "authenticated",
          exp: Math.floor(Date.now() / 1000) + 600,
          ...extra,
        }),
      ]);
    };
    const asUser = async <T>(fn: () => Promise<T>) => {
      await db.exec("set role authenticated");
      try {
        return await fn();
      } finally {
        await db.exec("reset role");
      }
    };
    const read = async (fn: string, id: string) =>
      (await db.query<
        {
          value: {
            caller: Record<string, unknown>;
            perception?: Record<string, unknown>;
            event?: Record<string, unknown>;
          } | null;
        }
      >(`select public.${fn}($1) as value`, [id])).rows[0].value;
    await t.step(
      "apply preserves every existing store and grants only authenticated EXECUTE",
      async () => {
        await db.exec(migration);
        assert.deepEqual(await snapshot(), before);
        for (const fn of rpcs) {
          for (
            const role of [
              "anon",
              "authenticated",
              "service_role",
              "public_probe",
            ]
          ) {
            assert.deepEqual(
              (await db.query(
                "select has_function_privilege($1,$2,'EXECUTE') as allowed",
                [role, "public." + fn],
              )).rows,
              [{ allowed: role === "authenticated" }],
            );
          }
        }
        const functions = (await db.query<
          { prosecdef: boolean; provolatile: string; proconfig: string[] }
        >(
          "select prosecdef,provolatile,proconfig from pg_proc where pronamespace='public'::regnamespace and not(oid=any($1::oid[]))",
          [fnIds],
        )).rows;
        assert.equal(functions.length, 3);
        for (const f of functions) {
          assert.equal(f.prosecdef, true);
          assert.equal(f.provolatile, "s");
          assert.deepEqual(f.proconfig, ["search_path=pg_catalog"]);
        }
        for (const table of tables.filter((n) => n !== "charmaine_memories")) {
          for (
            const p of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"]
          ) {
            assert.deepEqual(
              (await db.query(
                "select has_table_privilege('authenticated',$1,$2) as allowed",
                [table, p],
              )).rows,
              [{ allowed: false }],
            );
          }
        }
      },
    );
    await t.step(
      "authenticated callers resolve correctly and see only allowed data",
      async () => {
        for (
          const [surface, persona, own, hidden] of [
            ["chatgpt", "syzeline", syzId, cryId],
            ["antigravity", "syzeline", syzId, cryId],
            ["gemini", "cryavelle", cryId, syzId],
          ]
        ) {
          await claim(surface, {
            persona_id: "spoof",
            surface_id: "spoof",
            user_metadata: { persona_id: "spoof" },
          });
          await asUser(async () => {
            const c = (await db.query<
              { persona_id: string; surface_id: string; access_scope: string }
            >("select * from runtime_persona_caller()")).rows;
            assert.equal(c.length, 1);
            assert.equal(c[0].persona_id, persona);
            assert.equal(c[0].surface_id, surface);
            assert.equal(c[0].access_scope, "multi_persona:read");
            assert.ok(await read("runtime_read_shared_event", eventId));
            assert.equal(
              (await read("runtime_read_persona_perception", own))?.perception
                ?.owner_persona_id,
              persona,
            );
            assert.equal(
              await read("runtime_read_persona_perception", hidden),
              null,
            );
            await rejects(
              () => db.exec("select * from shared_events"),
              "42501",
            );
            await rejects(
              () => db.exec("select * from resolve_persona_caller()"),
              "42501",
            );
          });
        }
      },
    );
    await t.step(
      "expiry audience unknown issuer/client and cross-account fail closed at direct RPC",
      async () => {
        for (
          const bad of [
            { exp: 0 },
            { exp: null },
            { exp: "99999999999" },
            { aud: "wrong" },
            { aud: null },
            { aud: ["authenticated", 1] },
            { client_id: "unknown" },
            { iss: "https://other.example.test" },
            { sub: other },
            { sub: "not-uuid" },
            { role: "service_role" },
          ]
        ) {
          await claim("gemini", bad);
          await asUser(async () => {
            assert.equal(
              await read("runtime_read_shared_event", eventId),
              null,
            );
            assert.equal(
              await read("runtime_read_persona_perception", cryId),
              null,
            );
          });
        }
        await claim("gemini", { aud: ["authenticated"] });
        assert.ok(
          await asUser(() => read("runtime_read_shared_event", eventId)),
        );
      },
    );
    await t.step(
      "share preserves owner and revoke/binding changes apply to the next request",
      async () => {
        await claim();
        await db.query(
          "insert into persona_perception_grants values ($1,'cryavelle')",
          [syzId],
        );
        const shared = await asUser(() =>
          read("runtime_read_persona_perception", syzId)
        );
        assert.equal(shared?.perception?.owner_persona_id, "syzeline");
        assert.equal(shared?.perception?.reader_persona_id, "cryavelle");
        assert.equal(shared?.perception?.shared_event_id, eventId);
        await db.exec("delete from persona_perception_grants");
        assert.equal(
          await asUser(() => read("runtime_read_persona_perception", syzId)),
          null,
        );
        await db.exec(
          "begin; delete from shared_event_persona_grants where persona_id='cryavelle'",
        );
        assert.equal(
          await asUser(() => read("runtime_read_persona_perception", cryId)),
          null,
        );
        await db.exec("rollback");
        await db.exec(
          "begin; delete from persona_client_bindings where surface_id='gemini'",
        );
        assert.equal(
          await asUser(() => read("runtime_read_shared_event", eventId)),
          null,
        );
        await db.exec("rollback");
        assert.deepEqual(await snapshot(), before);
      },
    );
    await t.step(
      "unauthorized roles and all multi-persona writes remain denied",
      async () => {
        for (const role of ["anon", "service_role", "public_probe"]) {
          await db.exec("set role " + role);
          try {
            await rejects(
              () => read("runtime_read_shared_event", eventId),
              "42501",
            );
          } finally {
            await db.exec("reset role");
          }
        }
        await claim();
        await asUser(async () => {
          for (
            const table of tables.filter((n) => n !== "charmaine_memories")
          ) await rejects(() => db.exec("delete from " + table), "42501");
          await rejects(
            () =>
              db.exec(
                "insert into shared_events(factual_core) values ('forbidden')",
              ),
            "42501",
          );
          await rejects(
            () =>
              db.exec(
                "update persona_perceptions set interpretation='forbidden'",
              ),
            "42501",
          );
        });
        assert.deepEqual(await snapshot(), before);
      },
    );
    await t.step(
      "replay and dependent rollback are atomic; clean rollback restores Step 5",
      async () => {
        // Parsed SQL bodies retain catalog dependencies on Step 5 helpers.
        // Even an operator bypassing Step 5's populated-data guard cannot
        // silently remove a helper still required by the runtime capability.
        for (
          const fn of [
            "read_visible_shared_event(uuid)",
            "read_visible_persona_perception(uuid)",
          ]
        ) {
          await rejects(
            () => db.exec("drop function public." + fn + " restrict"),
            "2BP01",
          );
        }
        await rejects(() => db.exec(migration), "42723");
        await db.exec("rollback");
        await db.exec(
          "create view runtime_dependency as select * from runtime_persona_caller()",
        );
        await rejects(() => db.exec(rollback), "2BP01");
        await db.exec("rollback");
        assert.ok(
          await asUser(() => read("runtime_read_shared_event", eventId)),
        );
        await db.exec("drop view runtime_dependency");
        await db.exec(rollback);
        assert.deepEqual(await snapshot(), before);
        for (const fn of rpcs) {
          assert.deepEqual(
            (await db.query("select to_regprocedure($1) as fn", [
              "public." + fn,
            ])).rows,
            [{ fn: null }],
          );
        }
        await db.exec(migration);
        await db.exec(rollback);
        assert.deepEqual(await snapshot(), before);
      },
    );
  } finally {
    await db.close();
  }
});
