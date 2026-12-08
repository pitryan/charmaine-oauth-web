// Offline builder. No network, credentials, project link, or deployment.
export const STAGING_REF = "vaadbtzszqdirjbptrnd";
export const PRODUCTION_REF = "qagkpcxikmpsgisqkqsy";
export const migrations = [
  "20261123000000_charmaine_memory_owner_writes.sql",
  "20261123010000_charmaine_memory_correction_delete.sql",
  "20261124000000_charmaine_memory_semantics.sql",
  "20261202000000_persona_identities.sql",
  "20261202010000_shared_events.sql",
  "20261202020000_persona_perceptions.sql",
  "20261202030000_persona_access_boundary.sql",
  "20261202040000_persona_runtime_reads.sql",
  "20261203000000_reina_antigravity.sql",
] as const;

export function assertTarget(ref: string) {
  if (ref === PRODUCTION_REF || ref !== STAGING_REF) {
    throw new Error(
      "Refusing target: only the reviewed staging ref is allowed",
    );
  }
}

export async function build(ref: string): Promise<string> {
  assertTarget(ref);
  const here = new URL("./", import.meta.url);
  const sources = [
    ["baseline.sql", await Deno.readTextFile(new URL("baseline.sql", here))],
    ...await Promise.all(migrations.map(async (name) => [
      name,
      await Deno.readTextFile(
        new URL("../../supabase/migrations/" + name, here),
      ),
    ])),
  ];
  const chunks = [
    "-- Generated staging-only bundle. Execute ONLY via the guarded runner.",
    "begin;",
    `do $$ begin
      if exists (select 1 from pg_tables where schemaname = 'public')
        or exists (select 1 from pg_namespace where nspname = 'constellia_staging') then
        raise exception 'Staging must be empty; refusing bootstrap/replay';
      end if;
    end $$;`,
    "create schema constellia_staging;",
    "revoke all on schema constellia_staging from public, anon, authenticated, service_role;",
    `create table constellia_staging.manifest (
      source text primary key, sha256 text not null,
      applied_at timestamptz not null default now()
    );`,
    "revoke all on constellia_staging.manifest from public, anon, authenticated, service_role;",
  ];
  for (const [name, sql] of sources) {
    const hash = [
      ...new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(sql.replaceAll("\r\n", "\n")),
        ),
      ),
    ].map((b) => b.toString(16).padStart(2, "0")).join("");
    // Preserve statements, but combine transaction envelopes into one atomic
    // bootstrap. No historical migration file is edited.
    chunks.push(
      "-- Source: " + name,
      sql.replace(/^\s*(?:begin|commit);\s*$/gmi, ""),
    );
    chunks.push(
      `insert into constellia_staging.manifest(source, sha256) values ('${name}', '${hash}');`,
    );
  }
  chunks.push("commit;");
  return chunks.join("\n");
}
if (import.meta.main) {
  const [ref, output] = Deno.args;
  if (!output) throw new Error("Usage: build.ts <staging-ref> <output.sql>");
  await Deno.writeTextFile(output, await build(ref));
  console.log(
    "Built atomic staging bootstrap: empty prerequisite + 9 migrations",
  );
}
