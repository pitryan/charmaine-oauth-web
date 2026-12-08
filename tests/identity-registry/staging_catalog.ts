// Explicit hosted read-only comparison; NOT part of default test execution.
import { PGlite } from "@electric-sql/pglite";
import { assertTarget, build, STAGING_REF } from "../../tools/staging/build.ts";
import { fileURLToPath } from "node:url";
assertTarget(Deno.args[0]);
const db = new PGlite();
try {
  await db.exec(
    `create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    grant usage on schema auth,public to anon,authenticated,service_role;`,
  );
  await db.exec(await build(STAGING_REF));
  const path = new URL("../../tools/staging/catalog.sql", import.meta.url);
  const expected =
    (await db.query<{ kind: string; name: string; definition: string }>(
      await Deno.readTextFile(path),
    )).rows;
  const r = await new Deno.Command("supabase", {
    args: [
      "db",
      "query",
      `--remote=${STAGING_REF}`,
      "--read-only",
      "--file",
      fileURLToPath(path),
      "--output",
      "json",
    ],
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!r.success) throw new Error("Staging catalog query failed");
  const actual = JSON.parse(new TextDecoder().decode(r.stdout))
    .rows as typeof expected;
  const normalize = (row: typeof expected[number]) =>
    JSON.stringify([
      row.kind,
      row.name,
      row.definition.replaceAll(/\s+/g, " ").trim(),
    ]);
  const wanted = new Set(expected.map(normalize));
  const found = new Set(actual.map(normalize));
  const missing = expected.filter((r) => !found.has(normalize(r))).map((r) =>
    `${r.kind}:${r.name}`
  );
  const unexpected = actual.filter((r) => !wanted.has(normalize(r))).map((r) =>
    `${r.kind}:${r.name}`
  );
  if (missing.length || unexpected.length) {
    console.error(JSON.stringify({ missing, unexpected }));
    throw new Error("Staging catalog differs from repository bootstrap");
  }
  console.log(
    `PASS: ${expected.length} staging catalog entries match the repository bootstrap (columns, constraints, indexes, policies, functions, triggers, RLS).`,
  );
} finally {
  await db.close();
}
