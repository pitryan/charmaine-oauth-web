import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { assertTarget, build, STAGING_REF } from "../../tools/staging/build.ts";

Deno.test("staging bootstrap rejects other targets and atomically installs repository migrations", async () => {
  for (
    const ref of [
      "",
      "qagkpcxikmpsgisqkqsy",
      "main",
      "staging",
      "https://vaadbtzszqdirjbptrnd.supabase.co",
    ]
  ) {
    assert.throws(() => assertTarget(ref));
  }
  const db = new PGlite();
  try {
    await db.exec(
      `create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.jwt() returns jsonb language sql as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
      create function auth.uid() returns uuid language sql as $$ select (auth.jwt()->>'sub')::uuid $$;
      grant usage on schema public, auth to authenticated, anon, service_role;`,
    );
    const sql = await build(STAGING_REF);
    // An error near the end must not leave a partially bootstrapped database.
    await assert.rejects(() =>
      db.exec(sql.replace(/commit;\s*$/, "select 1/0; commit;"))
    );
    await db.exec("rollback;");
    assert.deepEqual(
      (await db.query(
        "select tablename from pg_tables where schemaname='public'",
      )).rows,
      [],
    );
    await db.exec(sql);
    assert.deepEqual(
      (await db.query(
        "select surface_id,persona_id from public.persona_surfaces order by surface_id",
      )).rows,
      [{ surface_id: "antigravity", persona_id: "reina" }, {
        surface_id: "chatgpt",
        persona_id: "syzeline",
      }, { surface_id: "gemini", persona_id: "cryavelle" }],
    );
    assert.equal(
      (await db.query("select * from constellia_staging.manifest")).rows.length,
      10,
    );
    assert.equal(
      (await db.query("select * from public.charmaine_memories")).rows.length,
      0,
    );
    assert.deepEqual(
      (await db.query(
        "select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity",
      )).rows,
      [],
    );
    await assert.rejects(() => db.exec(sql));
    await db.exec("rollback;");
    assert.equal(
      (await db.query("select * from public.persona_identities")).rows.length,
      3,
    );
  } finally {
    await db.close();
  }
});
