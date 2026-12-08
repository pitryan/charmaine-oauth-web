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

const eventMigration = await Deno.readTextFile(
  new URL(
    "../../supabase/migrations/20261202010000_shared_events.sql",
    import.meta.url,
  ),
);
const eventRollback = await Deno.readTextFile(
  new URL(
    "../../supabase/rollbacks/20261202010000_shared_events.sql",
    import.meta.url,
  ),
);
Deno.test("shared events lifecycle preserves legacy and registry", async (t) => {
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
    await db.exec(migration);
    assert.deepEqual(await identities(db), seeds);
    const before = await legacySnapshot(db);
    const registryBefore = await identities(db);
    const unchanged = async () => {
      assert.deepEqual(await legacySnapshot(db), before);
      assert.deepEqual(await identities(db), registryBefore);
    };
    await t.step(
      "apply creates empty factual storage with safe defaults",
      async () => {
        await db.exec(eventMigration);
        assert.deepEqual(
          (await db.query("select * from shared_events")).rows,
          [],
        );
        const { rows } = await db.query<
          {
            event_id: string;
            canon_status: string;
            occurred_on: null;
            participants: string[];
          }
        >(
          "insert into shared_events(factual_core) values ('Synthetic event') returning *",
        );
        assert.match(rows[0].event_id, /^[0-9a-f-]{36}$/);
        assert.equal(rows[0].canon_status, "draft");
        assert.equal(rows[0].occurred_on, null);
        assert.deepEqual(rows[0].participants, []);
        await db.exec(
          "insert into shared_events(factual_core, occurred_on, location, participants, canon_status) values ('Reviewed synthetic event', '2026-12-02', 'Local fixture', ARRAY['Pit','Syzeline','Cryavelle'], 'canon')",
        );
        await unchanged();
      },
    );
    await t.step(
      "rejects invalid facts dates status and participants",
      async () => {
        for (const value of ["", " ", " Leading", "x".repeat(10001)]) {
          await expectSqlError(
            () =>
              db.query("insert into shared_events(factual_core) values ($1)", [
                value,
              ]),
            "23514",
          );
        }
        await expectSqlError(
          () =>
            db.exec("insert into shared_events(factual_core) values (null)"),
          "23502",
        );
        for (
          const assignment of [
            "canon_status='published'",
            "occurred_on='infinity'",
            "location=' '",
            "participants=ARRAY[NULL]::text[]",
            "participants=ARRAY['']",
            "participants=array_fill('A'::text, ARRAY[101])",
          ]
        ) {
          await expectSqlError(
            () => db.exec("update shared_events set " + assignment),
            "23514",
          );
        }
        await expectSqlError(
          () => db.exec("update shared_events set occurred_on='2026-02-30'"),
          "22008",
        );
        await expectSqlError(
          () =>
            db.exec("insert into shared_events select * from shared_events"),
          "23505",
        );
      },
    );
    await t.step(
      "denies API access including service role and PUBLIC",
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
            assert.deepEqual(
              (await db.query(
                "select has_table_privilege($1, 'shared_events', $2) as allowed",
                [role, privilege],
              )).rows,
              [{ allowed: false }],
            );
          }
          await db.exec("set role " + role);
          try {
            for (
              const sql of [
                "select * from shared_events",
                "insert into shared_events(factual_core) values ('Forbidden')",
                "update shared_events set canon_status='canon'",
                "delete from shared_events",
              ]
            ) {
              await expectSqlError(() => db.exec(sql), "42501");
            }
          } finally {
            await db.exec("reset role");
          }
        }
        await db.exec(
          "grant select on shared_events to authenticated; set role authenticated",
        );
        try {
          assert.deepEqual(
            (await db.query("select * from shared_events")).rows,
            [],
          );
        } finally {
          await db.exec(
            "reset role; revoke select on shared_events from authenticated",
          );
        }
        await unchanged();
      },
    );
    await t.step(
      "duplicate apply and dependent rollback preserve events",
      async () => {
        const events =
          (await db.query("select * from shared_events order by event_id"))
            .rows;
        await expectSqlError(() => db.exec(eventMigration), "42P07");
        await db.exec("rollback");
        assert.deepEqual(
          (await db.query("select * from shared_events order by event_id"))
            .rows,
          events,
        );
        // Populated table rollback must abort atomically with SQLSTATE 55000.
        await expectSqlError(() => db.exec(eventRollback), "55000");
        await db.exec("rollback");
        assert.deepEqual(
          (await db.query("select * from shared_events order by event_id"))
            .rows,
          events,
        );
        // Empty table with dependent FK still aborts with SQLSTATE 2BP01.
        await db.exec("delete from shared_events");
        await db.exec(
          "create table future_perceptions(event_id uuid references shared_events)",
        );
        await expectSqlError(() => db.exec(eventRollback), "2BP01");
        await db.exec("rollback");
        await unchanged();
        await db.exec("drop table future_perceptions");
      },
    );
    await t.step(
      "rollback and reapply preserve both previous stores",
      async () => {
        await db.exec(eventRollback);
        assert.deepEqual(
          (await db.query(
            "select to_regclass('public.shared_events') as relation",
          )).rows,
          [{ relation: null }],
        );
        await unchanged();
        await db.exec(eventMigration);
        assert.deepEqual(
          (await db.query("select * from shared_events")).rows,
          [],
        );
        await unchanged();
        await db.exec(eventRollback);
        await unchanged();
        await db.exec(rollback);
      },
    );
  } finally {
    await db.close();
  }
});
