import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { makeMemories } from "../integration/fixtures.ts";

// Read the exact reviewed SQL; do not duplicate its implementation in fixtures.
const migration = await Deno.readTextFile(
  new URL(
    "../../supabase/migrations/20261202000000_persona_identities.sql",
    import.meta.url,
  ),
);
const rollback = await Deno.readTextFile(
  new URL(
    "../../supabase/rollbacks/20261202000000_persona_identities.sql",
    import.meta.url,
  ),
);
const legacySchema = await Deno.readTextFile(
  new URL(
    "../integration/supabase/migrations/00000000000000_local_test_schema.sql",
    import.meta.url,
  ),
);

const ownerA = "20000000-0000-4000-8000-000000000001";
const ownerB = "20000000-0000-4000-8000-000000000002";
const seeds = [
  { persona_id: "cryavelle", display_name: "Cryavelle" },
  { persona_id: "syzeline", display_name: "Syzeline" },
];

async function expectSqlError(action: () => Promise<unknown>, code: string) {
  await assert.rejects(action, (error: unknown) => {
    assert.equal((error as { code?: string }).code, code);
    return true;
  });
}

async function identities(db: PGlite) {
  return (await db.query(
    "select * from public.persona_identities order by persona_id",
  )).rows;
}

async function legacySnapshot(db: PGlite) {
  const queries = {
    rows: "select * from public.charmaine_memories order by memory_key",
    table: `select relrowsecurity, relforcerowsecurity, relacl::text
      from pg_class where oid = 'public.charmaine_memories'::regclass`,
    columns: `select a.attname, format_type(a.atttypid, a.atttypmod) as type,
      a.attnotnull, a.attidentity, a.attgenerated, a.attacl::text,
      pg_get_expr(d.adbin, d.adrelid) as default_value
      from pg_attribute a left join pg_attrdef d
        on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attrelid = 'public.charmaine_memories'::regclass
        and a.attnum > 0 and not a.attisdropped order by a.attnum`,
    constraints:
      `select conname, contype, pg_get_constraintdef(oid) as definition
      from pg_constraint
      where conrelid = 'public.charmaine_memories'::regclass order by conname`,
    indexes: `select indexname, indexdef from pg_indexes
      where schemaname = 'public' and tablename = 'charmaine_memories'
      order by indexname`,
    policies: `select * from pg_policies
      where schemaname = 'public' and tablename = 'charmaine_memories'
      order by policyname`,
    triggers: `select tgname, pg_get_triggerdef(oid) as definition
      from pg_trigger where tgrelid = 'public.charmaine_memories'::regclass
      order by tgname`,
    functions: `select proname, pg_get_functiondef(oid) as definition,
      proacl::text from pg_proc where pronamespace = 'public'::regnamespace
      order by proname, oid`,
  };
  const result: Record<string, unknown> = {};
  for (const [name, query] of Object.entries(queries)) {
    result[name] = (await db.query(query)).rows;
  }
  return result;
}

Deno.test("identity registry lifecycle preserves the frozen legacy model", async (t) => {
  // No data directory, URL, credentials, environment, or network is involved.
  // PGlite runs actual PostgreSQL in memory; auth below is a synthetic stub.
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create role registry_public_probe;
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
      [
        JSON.stringify(makeMemories(ownerA, ownerB)),
      ],
    );
    // Model broad Supabase-style inherited defaults. RLS alone cannot protect
    // against service_role's BYPASSRLS; the migration must revoke privileges.
    await db.exec(`alter default privileges in schema public
      grant all on tables to public, anon, authenticated, service_role`);
    const before = await legacySnapshot(db);

    await t.step(
      "applies exact migration and seeds independent identities",
      async () => {
        await db.exec(migration);
        assert.deepEqual(await identities(db), seeds);
        assert.deepEqual(await legacySnapshot(db), before);
        const state = await db.query(`select relrowsecurity from pg_class
        where oid = 'public.persona_identities'::regclass`);
        assert.deepEqual(state.rows, [{ relrowsecurity: true }]);
        assert.deepEqual(
          (await db.query(`select policyname from pg_policies
        where schemaname = 'public' and tablename = 'persona_identities'`))
            .rows,
          [],
        );
      },
    );

    await t.step(
      "supports another persona and rejects invalid or duplicate identities",
      async () => {
        await db.query(
          "insert into public.persona_identities values ($1, $2)",
          [
            "future_persona_3",
            "Future Persona",
          ],
        );
        assert.equal((await identities(db)).length, 3);
        for (
          const id of [
            "",
            "Syzeline",
            "3persona",
            "with space",
            "with-dash",
            "écho",
            "persona_é",
            "persona\n",
            "a".repeat(65),
          ]
        ) {
          await expectSqlError(() =>
            db.query(
              "insert into public.persona_identities values ($1, 'Invalid')",
              [id],
            ), "23514");
        }
        for (
          const name of [
            "",
            " Leading",
            "Trailing ",
            " ",
            "\t",
            "\n",
            "x".repeat(121),
          ]
        ) {
          await expectSqlError(() =>
            db.query(
              "insert into public.persona_identities values ('invalid_name', $1)",
              [name],
            ), "23514");
        }
        await expectSqlError(() =>
          db.exec(
            "insert into public.persona_identities values (null, 'Missing ID')",
          ), "23502");
        await expectSqlError(() =>
          db.exec(
            "insert into public.persona_identities values ('missing_name', null)",
          ), "23502");
        await expectSqlError(() =>
          db.exec(
            "insert into public.persona_identities values ('syzeline', 'Impersonator')",
          ), "23505");
        await db.exec(
          "delete from public.persona_identities where persona_id = 'future_persona_3'",
        );
        assert.deepEqual(await identities(db), seeds);
      },
    );

    await t.step(
      "revokes all API privileges including service-role and PUBLIC defaults",
      async () => {
        for (
          const role of [
            "anon",
            "authenticated",
            "service_role",
            "registry_public_probe",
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
            const result = await db.query<{ allowed: boolean }>(
              "select has_table_privilege($1, 'public.persona_identities', $2) as allowed",
              [role, privilege],
            );
            assert.equal(
              result.rows[0].allowed,
              false,
              `${role}: ${privilege}`,
            );
          }
          await db.exec(`set role ${role}`);
          try {
            for (
              const query of [
                "select * from public.persona_identities",
                "insert into public.persona_identities values ('forbidden', 'Forbidden')",
                "update public.persona_identities set display_name = 'Forbidden'",
                "delete from public.persona_identities",
              ]
            ) await expectSqlError(() => db.exec(query), "42501");
          } finally {
            await db.exec("reset role");
          }
        }
        assert.deepEqual(await identities(db), seeds);
        // Prove default-deny RLS also works if SELECT is accidentally regranted.
        await db.exec(
          "grant select on public.persona_identities to authenticated; set role authenticated",
        );
        try {
          assert.deepEqual(await identities(db), []);
        } finally {
          await db.exec(
            "reset role; revoke select on public.persona_identities from authenticated",
          );
        }
      },
    );

    await t.step(
      "reapplying fails without overwriting registry or legacy data",
      async () => {
        await db.exec(
          "update public.persona_identities set display_name = 'Reviewed label' where persona_id = 'syzeline'",
        );
        const registryBefore = await identities(db);
        await expectSqlError(() => db.exec(migration), "42P07");
        await db.exec("rollback");
        assert.deepEqual(await identities(db), registryBefore);
        assert.deepEqual(await legacySnapshot(db), before);
      },
    );

    await t.step(
      "rollback refuses dependents and leaves both stores intact",
      async () => {
        await db.exec(`create table public.future_perceptions (
        persona_id text references public.persona_identities(persona_id)
      )`);
        const registryBefore = await identities(db);
        await expectSqlError(() => db.exec(rollback), "2BP01");
        await db.exec("rollback");
        assert.deepEqual(await identities(db), registryBefore);
        assert.deepEqual(await legacySnapshot(db), before);
        await db.exec("drop table public.future_perceptions");
      },
    );

    await t.step(
      "rollback removes only registry and permits a fresh reapply",
      async () => {
        await db.exec(rollback);
        assert.deepEqual(
          (await db.query(
            "select to_regclass('public.persona_identities') as registry",
          )).rows,
          [{ registry: null }],
        );
        assert.deepEqual(await legacySnapshot(db), before);
        await db.exec(migration);
        assert.deepEqual(await identities(db), seeds);
        assert.deepEqual(await legacySnapshot(db), before);
        await db.exec(rollback);
        assert.deepEqual(await legacySnapshot(db), before);
      },
    );
  } finally {
    await db.close();
  }
});
