import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { makeMemories } from "../integration/fixtures.ts";

const sql = (p: string) => Deno.readTextFile(new URL(p, import.meta.url));
const migration = await sql(
  "../../supabase/migrations/20261203000000_reina_antigravity.sql",
);
const rollback = await sql(
  "../../supabase/rollbacks/20261203000000_reina_antigravity.sql",
);
const prior = await Promise.all([
  "20261202000000_persona_identities.sql",
  "20261202010000_shared_events.sql",
  "20261202020000_persona_perceptions.sql",
  "20261202030000_persona_access_boundary.sql",
  "20261202040000_persona_runtime_reads.sql",
].map((p) => sql("../../supabase/migrations/" + p)));
const legacy = await sql(
  "../integration/supabase/migrations/00000000000000_local_test_schema.sql",
);
const events = await sql("./fixtures/persona_perceptions.sql");
const access = await sql("./fixtures/persona_access_boundary.sql");
const subject = "20000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
const event = "40000000-0000-4000-8000-000000000001";
const syz = "50000000-0000-4000-8000-000000000001";
const cry = "50000000-0000-4000-8000-000000000002";
type Row = Record<string, unknown>;
const sortRows = (rows: Row[]) =>
  rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
async function rejects(action: () => Promise<unknown>, code: string) {
  await assert.rejects(action, (e: unknown) => {
    assert.equal((e as { code: string }).code, code);
    return true;
  });
}

Deno.test("Reina migration changes only identity and Antigravity routing with guarded rollback", async (t) => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      grant usage on schema public to public; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
      alter default privileges in schema public grant all on tables to public,anon,authenticated,service_role;
      alter default privileges in schema public grant execute on functions to public,anon,authenticated,service_role;
    `);
    await db.exec(legacy);
    await db.query("insert into auth.users values ($1),($2)", [subject, other]);
    await db.query(
      "insert into charmaine_memories select * from jsonb_populate_recordset(null::charmaine_memories,$1::jsonb)",
      [JSON.stringify(makeMemories(subject, other))],
    );
    for (const p of prior) await db.exec(p);
    await db.exec(events);
    await db.exec(access);
    const tables = (await db.query<{ relname: string }>(
      "select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' order by relname",
    )).rows.map((r) => r.relname);
    const snapshot = async () => {
      const rows: Record<string, Row[]> = {};
      for (const table of tables) {
        rows[table] = sortRows(
          (await db.query<{ data: Row }>(
            `select to_jsonb(t) as data from public.${table} t`,
          )).rows.map((r) => r.data),
        );
      }
      return {
        rows,
        relations: (await db.query(
          "select oid,relname,relacl::text,relrowsecurity,relforcerowsecurity from pg_class where relnamespace='public'::regnamespace order by oid",
        )).rows,
        columns: (await db.query(
          "select a.attrelid,a.attnum,a.attname,a.atttypid,a.attnotnull,a.attacl::text,pg_get_expr(d.adbin,d.adrelid) as default_value from pg_attribute a join pg_class c on c.oid=a.attrelid left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where c.relnamespace='public'::regnamespace and a.attnum>0 and not a.attisdropped order by a.attrelid,a.attnum",
        )).rows,
        constraints: (await db.query(
          "select oid,conname,pg_get_constraintdef(oid) as def from pg_constraint where connamespace='public'::regnamespace order by oid",
        )).rows,
        indexes: (await db.query(
          "select indexname,indexdef from pg_indexes where schemaname='public' order by indexname",
        )).rows,
        triggers: (await db.query(
          "select t.oid,pg_get_triggerdef(t.oid) as def from pg_trigger t join pg_class c on c.oid=t.tgrelid where c.relnamespace='public'::regnamespace order by t.oid",
        )).rows,
        policies: (await db.query(
          "select * from pg_policies where schemaname='public' order by tablename,policyname",
        )).rows,
        functions: (await db.query(
          "select oid,proacl::text,pg_get_functiondef(oid) as def from pg_proc where pronamespace='public'::regnamespace order by oid",
        )).rows,
      };
    };
    const before = await snapshot();
    const after = structuredClone(before);
    after.rows.persona_identities.push({
      persona_id: "reina",
      display_name: "Reina Kirana",
    });
    sortRows(after.rows.persona_identities);
    after.rows.persona_surfaces.find((r) => r.surface_id === "antigravity")!
      .persona_id = "reina";
    sortRows(after.rows.persona_surfaces);
    const failedTransaction = async (script: string, code = "55000") => {
      const original = await snapshot();
      try {
        await rejects(() => db.exec(script), code);
      } finally {
        await db.exec("rollback");
      }
      assert.deepEqual(await snapshot(), original);
    };
    const claim = async (surface: string, extra: Row = {}) => {
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({
          iss: "https://auth.example.test",
          sub: subject,
          client_id: "fixture-" + surface,
          role: "authenticated",
          aud: "authenticated",
          exp: Math.floor(Date.now() / 1000) + 600,
          persona_id: "syzeline",
          surface_id: "chatgpt",
          user_metadata: { persona_id: "syzeline" },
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
        { value: { caller: Row; event?: Row; perception?: Row } | null }
      >(`select public.${fn}($1) as value`, [id])).rows[0].value;

    await t.step(
      "unexpected prior state is never adopted overwritten or partially applied",
      async () => {
        for (
          const [change, restore] of [
            [
              "insert into persona_identities values ('reina','Reina Kirana')",
              "delete from persona_identities where persona_id='reina'",
            ],
            [
              "insert into persona_identities values ('reina','Existing identity')",
              "delete from persona_identities where persona_id='reina'",
            ],
            [
              "update persona_surfaces set persona_id='cryavelle' where surface_id='antigravity'",
              "update persona_surfaces set persona_id='syzeline' where surface_id='antigravity'",
            ],
            [
              "update persona_surfaces set persona_id='cryavelle' where surface_id='chatgpt'",
              "update persona_surfaces set persona_id='syzeline' where surface_id='chatgpt'",
            ],
            [
              "delete from persona_client_bindings where surface_id='antigravity'; delete from persona_surfaces where surface_id='antigravity'",
              "insert into persona_surfaces values ('antigravity','syzeline'); insert into persona_client_bindings values ('https://auth.example.test','fixture-antigravity','antigravity')",
            ],
          ]
        ) {
          await db.exec(change);
          await failedTransaction(migration);
          await db.exec(restore);
          assert.deepEqual(await snapshot(), before);
        }
      },
    );
    await t.step(
      "a failure after identity insertion atomically restores the original registry",
      async () => {
        await db.exec(
          `create function fail_remap() returns trigger language plpgsql as $$ begin
        if new.persona_id='reina' then raise exception 'synthetic fault' using errcode='23514'; end if;
        return new; end; $$;
        create trigger fail_remap before update on persona_surfaces for each row execute function fail_remap();`,
        );
        await failedTransaction(migration, "23514");
        await db.exec(
          "drop trigger fail_remap on persona_surfaces; drop function fail_remap()",
        );
        assert.deepEqual(await snapshot(), before);
      },
    );
    await t.step(
      "apply adds exactly Reina and remaps only Antigravity; all data schema and ACLs otherwise identical",
      async () => {
        await db.exec(migration);
        assert.deepEqual(await snapshot(), after);
        assert.deepEqual(
          (await db.query(
            "select * from persona_identities where persona_id='reina'",
          )).rows,
          [{ persona_id: "reina", display_name: "Reina Kirana" }],
        );
        await rejects(
          () =>
            db.exec(
              "insert into persona_identities values ('reina','Duplicate')",
            ),
          "23505",
        );
        await failedTransaction(migration);
      },
    );
    await t.step(
      "final mappings ignore spoofed claims and Reina inherits no visibility",
      async () => {
        for (
          const [surface, persona, own] of [["chatgpt", "syzeline", syz], [
            "gemini",
            "cryavelle",
            cry,
          ], ["antigravity", "reina", null]]
        ) {
          await claim(surface!);
          await asUser(async () => {
            const caller = (await db.query(
              "select surface_id,persona_id from runtime_persona_caller()",
            )).rows;
            assert.deepEqual(caller, [{
              surface_id: surface,
              persona_id: persona,
            }]);
            assert.equal(
              Boolean(await read("runtime_read_shared_event", event)),
              own !== null,
            );
            for (const id of [syz, cry]) {
              const p = await read("runtime_read_persona_perception", id);
              if (id === own) {
                assert.equal(p?.perception?.owner_persona_id, persona);
              } else assert.equal(p, null);
            }
          });
        }
        await claim("unknown");
        assert.deepEqual(
          await asUser(async () =>
            (await db.query("select * from runtime_persona_caller()")).rows
          ),
          [],
        );
        assert.deepEqual(await snapshot(), after);
      },
    );
    await t.step(
      "Reina needs explicit event and perception grants and account scope; revoke preserves ownership",
      async () => {
        await claim("antigravity");
        await db.query(
          "insert into persona_perception_grants values ($1,'reina')",
          [syz],
        );
        assert.equal(
          await asUser(() => read("runtime_read_persona_perception", syz)),
          null,
        );
        await db.query(
          "insert into shared_event_persona_grants values ($1,'reina')",
          [event],
        );
        const p = await asUser(() =>
          read("runtime_read_persona_perception", syz)
        );
        assert.equal(p?.perception?.owner_persona_id, "syzeline");
        assert.equal(p?.perception?.reader_persona_id, "reina");
        assert.equal(p?.perception?.shared_event_id, event);
        assert.equal(p?.perception?.access_basis, "explicit_grant");
        assert.equal(
          await asUser(() => read("runtime_read_persona_perception", cry)),
          null,
        );
        await claim("antigravity", { sub: other });
        assert.equal(
          await asUser(() => read("runtime_read_shared_event", event)),
          null,
        );
        assert.equal(
          await asUser(() => read("runtime_read_persona_perception", syz)),
          null,
        );
        await claim("antigravity");
        await db.exec(
          "delete from persona_perception_grants where grantee_persona_id='reina'",
        );
        assert.equal(
          await asUser(() => read("runtime_read_persona_perception", syz)),
          null,
        );
        assert.ok(await asUser(() => read("runtime_read_shared_event", event)));
        await db.exec(
          "delete from shared_event_persona_grants where persona_id='reina'",
        );
        assert.equal(
          await asUser(() => read("runtime_read_shared_event", event)),
          null,
        );
        assert.deepEqual(await snapshot(), after);
      },
    );
    await t.step(
      "registration creates no perception and opens no API privileges",
      async () => {
        assert.deepEqual(
          (await db.query(
            "select * from persona_perceptions where persona_id='reina'",
          )).rows,
          [],
        );
        for (const role of ["anon", "authenticated", "service_role"]) {
          await db.exec("set role " + role);
          try {
            await rejects(
              () => db.exec("select * from persona_identities"),
              "42501",
            );
            await rejects(
              () =>
                db.exec(
                  "update persona_surfaces set persona_id='syzeline' where surface_id='antigravity'",
                ),
              "42501",
            );
          } finally {
            await db.exec("reset role");
          }
        }
        assert.deepEqual(await snapshot(), after);
      },
    );
    await t.step(
      "rollback refuses drift, known references and future destructive or restrictive dependencies",
      async () => {
        for (
          const [change, restore] of [
            [
              "update persona_identities set display_name='Changed name' where persona_id='reina'",
              "update persona_identities set display_name='Reina Kirana' where persona_id='reina'",
            ],
            [
              "update persona_surfaces set persona_id='cryavelle' where surface_id='antigravity'",
              "update persona_surfaces set persona_id='reina' where surface_id='antigravity'",
            ],
            [
              "insert into persona_surfaces values ('extra_surface','reina')",
              "delete from persona_surfaces where surface_id='extra_surface'",
            ],
            [
              `insert into shared_event_persona_grants values ('${event}','reina')`,
              "delete from shared_event_persona_grants where persona_id='reina'",
            ],
            [
              `insert into persona_perception_grants values ('${syz}','reina')`,
              "delete from persona_perception_grants where grantee_persona_id='reina'",
            ],
            [
              "create table unsafe_dependency (persona_id text references persona_identities on delete cascade)",
              "drop table unsafe_dependency",
            ],
          ]
        ) {
          await db.exec(change);
          await failedTransaction(rollback);
          await db.exec(restore);
          assert.deepEqual(await snapshot(), after);
        }
        // No autobiographical fixture for Reina: a generic FK proves that even
        // an unrecognized dependent row prevents deletion and reverts remapping.
        await db.exec(
          "create table dependent_config (persona_id text references persona_identities on delete restrict); insert into dependent_config values ('reina')",
        );
        await failedTransaction(rollback, "23001");
        assert.deepEqual(
          (await db.query("select * from dependent_config")).rows,
          [{ persona_id: "reina" }],
        );
        await db.exec("drop table dependent_config restrict");
        assert.deepEqual(await snapshot(), after);
      },
    );
    await t.step(
      "clean rollback restores exact baseline including original runtime mapping; reapply is safe",
      async () => {
        await db.exec(rollback);
        assert.deepEqual(await snapshot(), before);
        await claim("antigravity");
        assert.deepEqual(
          await asUser(async () =>
            (await db.query("select persona_id from runtime_persona_caller()"))
              .rows
          ),
          [{ persona_id: "syzeline" }],
        );
        await failedTransaction(rollback);
        await db.exec(migration);
        assert.deepEqual(await snapshot(), after);
        await db.exec(rollback);
        assert.deepEqual(await snapshot(), before);
      },
    );
  } finally {
    await db.close();
  }
});
