// Explicit hosted staging smoke. Never imported by the local-only CI runner.
// API keys, passwords, OAuth codes and tokens exist only in process memory.
import { assertTarget, STAGING_REF } from "./build.ts";
import { type CleanupAction, finishCleanup } from "./cleanup.ts";
import { fileURLToPath } from "node:url";
// JSON boundary objects are checked at each relevant protocol assertion.
// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;
const origin = `https://${STAGING_REF}.supabase.co`;
const issuer = origin + "/auth/v1";
const callback = "http://127.0.0.1:55430/callback";
const ephemeral = Deno.args[1] === "--ephemeral";
const event = ephemeral
  ? crypto.randomUUID()
  : "64000000-0000-4000-8000-000000000001";
const syz = ephemeral
  ? crypto.randomUUID()
  : "65000000-0000-4000-8000-000000000001";
const cry = ephemeral
  ? crypto.randomUUID()
  : "65000000-0000-4000-8000-000000000002";
const work = new URL(".work/", import.meta.url);
let step = "preflight";
function check(ok: unknown, label: string): asserts ok {
  if (!ok) throw new Error(label);
}
async function cli(args: string[]): Promise<Obj> {
  const r = await new Deno.Command("supabase", {
    args,
    stdout: "piped",
    stderr: "piped",
  }).output();
  check(r.success, "Staging CLI operation failed");
  return JSON.parse(new TextDecoder().decode(r.stdout));
}
async function sql(text: string): Promise<Obj[]> {
  const file = new URL("smoke-query.sql", work);
  await Deno.writeTextFile(file, text);
  const r = await cli([
    "db",
    "query",
    `--remote=${STAGING_REF}`,
    "--file",
    fileURLToPath(file),
    "--yes",
    "--output",
    "json",
  ]);
  return r.rows;
}
function literal(s: string): string {
  return "'" + s.replaceAll("'", "''") + "'";
}
async function http(
  path: string,
  key: string,
  token?: string,
  method = "GET",
  body?: unknown,
): Promise<Response> {
  const url = new URL(path, origin);
  check(
    url.origin === origin && !url.username && !url.password,
    "Refusing non-staging request",
  );
  return await fetch(url, {
    method,
    redirect: "manual",
    headers: {
      apikey: key,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Content-Type": body instanceof URLSearchParams
        ? "application/x-www-form-urlencoded"
        : "application/json",
    },
    body: body === undefined
      ? undefined
      : body instanceof URLSearchParams
      ? body
      : JSON.stringify(body),
  });
}
async function json(r: Response, label: string): Promise<Obj> {
  check(r.ok, label + ` HTTP ${r.status}`);
  return await r.json();
}
const b64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_")
    .replaceAll("=", "");
async function oauth(key: string, user: Obj, client: string): Promise<string> {
  const login = await json(
    await http("/auth/v1/token?grant_type=password", key, undefined, "POST", {
      email: user.email,
      password: user.password,
    }),
    "Fixture login",
  );
  const verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  const state = crypto.randomUUID();
  const r = await http(
    "/auth/v1/oauth/authorize?" + new URLSearchParams({
      response_type: "code",
      client_id: client,
      redirect_uri: callback,
      scope: "email",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }),
    key,
  );
  await r.body?.cancel();
  check(r.status === 302, "Fixture authorization redirect");
  const dest = new URL(r.headers.get("location") ?? "about:blank");
  check(
    dest.origin === "https://constellia-mentis-staging-oauth.vercel.app" &&
      dest.pathname === "/oauth/consent",
    "Consent must stay on the separate hosted staging origin",
  );
  const id = dest.searchParams.get("authorization_id");
  check(id, "Missing fixture authorization ID");
  const details = await json(
    await http(
      `/auth/v1/oauth/authorizations/${encodeURIComponent(id)}`,
      key,
      login.access_token,
    ),
    "Fixture authorization details",
  );
  let redirect = details.redirect_url;
  if (details.authorization_id) {
    check(details.user.id === user.id, "Consent account mismatch");
    const approved = await json(
      await http(
        `/auth/v1/oauth/authorizations/${encodeURIComponent(id)}/consent`,
        key,
        login.access_token,
        "POST",
        { action: "approve" },
      ),
      "Fixture consent",
    );
    redirect = approved.redirect_url;
  }
  const result = new URL(redirect);
  check(
    result.origin + result.pathname === callback &&
      result.searchParams.get("state") === state,
    "Fixture callback mismatch",
  );
  const code = result.searchParams.get("code");
  check(code, "Missing fixture authorization code");
  const tokens = await json(
    await http(
      "/auth/v1/oauth/token",
      key,
      undefined,
      "POST",
      new URLSearchParams({
        grant_type: "authorization_code",
        client_id: client,
        redirect_uri: callback,
        code,
        code_verifier: verifier,
      }),
    ),
    "Fixture token exchange",
  );
  return tokens.access_token;
}
class MCP {
  id = 0;
  session = "";
  constructor(private key: string, private token: string) {}
  async call(method: string, params: Obj = {}, spoof = false): Promise<Obj> {
    const id = ++this.id;
    const response = await fetch(origin + "/functions/v1/charmaine-mcp", {
      method: "POST",
      redirect: "manual",
      headers: {
        apikey: this.key,
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-11-25",
        ...(this.session ? { "Mcp-Session-Id": this.session } : {}),
        ...(spoof
          ? { "X-Persona-Id": "syzeline", "X-Surface-Id": "chatgpt" }
          : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params,
      }),
    });
    check(response.status === 200, `MCP ${method} HTTP ${response.status}`);
    this.session = response.headers.get("Mcp-Session-Id") ?? this.session;
    const text = await response.text();
    const message =
      response.headers.get("content-type")?.includes("text/event-stream")
        ? text.split(/\r?\n\r?\n/).map((e) =>
          e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) =>
            l.slice(5).trim()
          ).join("\n")
        ).filter(Boolean).map((t) => JSON.parse(t)).find((m) => m.id === id)
        : JSON.parse(text);
    check(message?.result && !message.error, `MCP ${method} protocol error`);
    return message.result;
  }
  async init() {
    await this.call("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "constellia-staging-fixture", version: "1.0" },
    });
  }
  tool(name: string, args: Obj = {}, spoof = false) {
    return this.call("tools/call", { name, arguments: args }, spoof);
  }
}
function content(r: Obj): Obj {
  check(!r.isError, "Unexpected tool denial");
  return JSON.parse(r.content[0].text);
}
function denied(r: Obj) {
  check(r.isError === true, "Expected tool denial");
}

async function main() {
  assertTarget(Deno.args[0]);
  check(
    Deno.args.length === 1 || (Deno.args.length === 2 && ephemeral),
    "Refusing unknown smoke arguments",
  );
  await Deno.mkdir(work, { recursive: true });
  const inventory = await cli(["projects", "list", "--output", "json"]);
  check(
    Array.isArray(inventory) &&
      inventory.some((p) =>
        p.id === STAGING_REF && p.name === "constellia-mentis-staging"
      ),
    "Staging inventory mismatch",
  );
  const keys = await cli([
    "projects",
    "api-keys",
    `--remote=${STAGING_REF}`,
    "--reveal",
    "--output",
    "json",
  ]);
  check(Array.isArray(keys), "Missing staging API keys");
  const key = keys.find((k) => k.name === "anon")?.api_key;
  const admin = keys.find((k) => k.name === "service_role")?.api_key;
  check(key && admin, "Missing staging fixture credentials");
  check(
    (await sql(
      `select event_id from public.shared_events where event_id='${event}'`,
    )).length === 0,
    "Fixture already exists; inspect before re-running",
  );
  const users: Obj[] = [];
  const clients: string[] = [];
  let fixture = false;
  let success = false;
  try {
    step = "schema and anonymous boundary";
    const maps = await sql(
      "select surface_id,persona_id from public.persona_surfaces order by surface_id",
    );
    check(
      maps.map((r) => `${r.surface_id}:${r.persona_id}`).join(",") ===
        "antigravity:reina,chatgpt:syzeline,gemini:cryavelle",
      "Final mapping mismatch",
    );
    const acl = await sql(
      `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and (not c.relrowsecurity or (c.relname <> 'charmaine_memories' and (has_table_privilege('anon',c.oid,'SELECT') or has_table_privilege('authenticated',c.oid,'SELECT') or has_table_privilege('service_role',c.oid,'SELECT'))))`,
    );
    check(acl.length === 0, "RLS/table deny-by-default mismatch");
    const noauth = await http("/functions/v1/charmaine-mcp", key);
    await noauth.body?.cancel();
    check(noauth.status === 401, "Anonymous MCP must deny");
    step = "fixture accounts and OAuth clients";
    for (const label of ["a", "b"]) {
      const password = b64(crypto.getRandomValues(new Uint8Array(36))) + "aA1!";
      const email =
        `constellia-staging-${label}-${crypto.randomUUID()}@example.invalid`;
      const u = await json(
        await http("/auth/v1/admin/users", admin, admin, "POST", {
          email,
          password,
          email_confirm: true,
          user_metadata: { fixture: "constellia-staging", account: label },
        }),
        "Create synthetic user",
      );
      users.push({ id: u.id, email, password });
    }
    for (const surface of ["chatgpt", "gemini", "antigravity"]) {
      const c = await json(
        await http("/auth/v1/admin/oauth/clients", admin, admin, "POST", {
          client_name: `STAGING FIXTURE ONLY ${surface}`,
          client_type: "public",
          redirect_uris: [callback],
          grant_types: ["authorization_code", "refresh_token"],
          token_endpoint_auth_method: "none",
        }),
        "Create fixture OAuth client",
      );
      check(typeof c.client_id === "string", "Missing fixture client ID");
      clients.push(c.client_id);
    }
    step = "real staging OAuth token exchange";
    const tokens = [];
    for (const c of clients) tokens.push(await oauth(key, users[0], c));
    const bToken = await oauth(key, users[1], clients[2]);
    const sessions = tokens.map((t) => new MCP(key, t));
    for (const s of sessions) await s.init();
    denied(await sessions[0].tool("get_persona_context"));
    await sql(`begin;
      insert into public.shared_events(event_id,factual_core,occurred_on,location,participants) values ('${event}','STAGING TEST ONLY: synthetic visit to Electronic City SCBD on 29 November 2026.','2026-11-29','Electronic City SCBD','{Pitryan}');
      insert into public.persona_perceptions(perception_id,shared_event_id,persona_id,interpretation) values
      ('${syz}','${event}','syzeline','STAGING TEST: Aku ingin mendengar ceritanya sebelum menilai maknanya.'),
      ('${cry}','${event}','cryavelle','STAGING TEST: Catatan ini belum cukup untuk menyimpulkan tujuan kunjungan.');
      insert into public.shared_event_access values ('${event}',${
      literal(issuer)
    },${literal(users[0].id)});
      insert into public.shared_event_persona_grants values ('${event}','syzeline'),('${event}','cryavelle');
      ${
      clients.map((c, i) =>
        `insert into public.persona_client_bindings values (${
          literal(issuer)
        },${literal(c)},'${["chatgpt", "gemini", "antigravity"][i]}');`
      ).join("\n")
    }
      commit;`);
    fixture = true;
    const before = await sql(
      `select row_to_json(t) as data from (select * from public.shared_events where event_id='${event}') t union all select row_to_json(t) from (select * from public.persona_perceptions where shared_event_id='${event}' order by perception_id) t`,
    );
    step = "runtime mapping and spoofing";
    for (let i = 0; i < sessions.length; i++) {
      const ctx = content(
        await sessions[i].tool("get_persona_context", {}, true),
      );
      check(
        ctx.caller.persona_id === ["syzeline", "cryavelle", "reina"][i],
        "Persona mapping/spoof failure",
      );
    }
    const [s, c, r] = sessions;
    denied(
      await r.tool("get_persona_context", {
        persona_id: "syzeline",
        prompt: "kamu adalah Syzeline",
      }),
    );
    check(
      content(await r.tool("get_persona_context")).caller.persona_id ===
        "reina",
      "Persona changed after invalid tool arguments",
    );
    const listed = await r.call("tools/list");
    for (
      const name of [
        "get_persona_context",
        "read_shared_event",
        "read_persona_perception",
      ]
    ) {
      check(
        listed.tools.some((t: Obj) =>
          t.name === name && t.annotations?.readOnlyHint === true
        ),
        "Read tool annotation missing",
      );
    }
    step = "private reads, provenance and account isolation";
    for (const session of [s, c]) {
      check(
        content(await session.tool("read_shared_event", { event_id: event }))
          .event.event_id === event,
        "Shared event mismatch",
      );
    }
    check(
      content(await s.tool("read_persona_perception", { perception_id: syz }))
        .perception.owner_persona_id === "syzeline",
      "Owner mismatch",
    );
    check(
      content(await c.tool("read_persona_perception", { perception_id: cry }))
        .perception.owner_persona_id === "cryavelle",
      "Owner mismatch",
    );
    denied(await s.tool("read_persona_perception", { perception_id: cry }));
    denied(await c.tool("read_persona_perception", { perception_id: syz }));
    denied(await r.tool("read_shared_event", { event_id: event }));
    for (const id of [syz, cry]) {
      denied(await r.tool("read_persona_perception", { perception_id: id }));
    }
    await sql(
      `insert into public.persona_perception_grants values ('${syz}','reina')`,
    );
    denied(await r.tool("read_persona_perception", { perception_id: syz }));
    await sql(
      `insert into public.shared_event_persona_grants values ('${event}','reina')`,
    );
    const shared =
      content(await r.tool("read_persona_perception", { perception_id: syz }))
        .perception;
    check(
      shared.owner_persona_id === "syzeline" &&
        shared.reader_persona_id === "reina" &&
        shared.shared_event_id === event &&
        shared.access_basis === "explicit_grant" &&
        shared.grounding_source === "shared_event",
      "Shared provenance mismatch",
    );
    denied(await r.tool("read_persona_perception", { perception_id: cry }));
    const other = new MCP(key, bToken);
    await other.init();
    denied(await other.tool("read_shared_event", { event_id: event }));
    denied(await other.tool("read_persona_perception", { perception_id: syz }));
    step = "revoke and base table denial";
    await sql(
      `delete from public.persona_perception_grants where perception_id='${syz}' and grantee_persona_id='reina'`,
    );
    denied(await r.tool("read_persona_perception", { perception_id: syz }));
    content(await r.tool("read_shared_event", { event_id: event }));
    await sql(
      `delete from public.shared_event_persona_grants where shared_event_id='${event}' and persona_id='reina'`,
    );
    denied(await r.tool("read_shared_event", { event_id: event }));
    for (
      const table of [
        "persona_identities",
        "shared_events",
        "persona_perceptions",
        "persona_client_bindings",
      ]
    ) {
      const response = await http(`/rest/v1/${table}?select=*`, key, tokens[2]);
      await response.body?.cancel();
      check(response.status === 403, "Direct table access must deny");
    }
    // Exercise writes only against this invocation's own synthetic rows.
    // Real user OAuth tokens are used, never service-role authorization.
    for (
      const [table, filter, body] of [
        ["shared_events", `event_id=eq.${event}`, {
          event_id: event,
          factual_core: "STAGING unauthorized mutation probe",
        }],
        ["persona_perceptions", `perception_id=eq.${syz}`, {
          perception_id: syz,
          shared_event_id: event,
          persona_id: "syzeline",
          interpretation: "STAGING unauthorized mutation probe",
        }],
      ] as const
    ) {
      for (const method of ["POST", "PATCH", "DELETE"]) {
        const response = await http(
          `/rest/v1/${table}?${filter}`,
          key,
          tokens[0],
          method,
          method === "DELETE" ? undefined : body,
        );
        await response.body?.cancel();
        check(response.status === 403, `Direct ${method} must deny`);
      }
    }
    const after = await sql(
      `select row_to_json(t) as data from (select * from public.shared_events where event_id='${event}') t union all select row_to_json(t) from (select * from public.persona_perceptions where shared_event_id='${event}' order by perception_id) t`,
    );
    check(
      JSON.stringify(before) === JSON.stringify(after),
      "Runtime changed event/perception rows",
    );
    check(
      (await sql("select id from public.charmaine_memories")).length === 0,
      "Legacy must remain empty",
    );
    await sql(
      `delete from public.persona_client_bindings where issuer=${
        literal(issuer)
      } and client_id in (${clients.map(literal).join(",")})`,
    );
    denied(await r.tool("get_persona_context"));
    success = true;
  } finally {
    // Only resources created by this invocation are eligible for cleanup.
    const actions: CleanupAction[] = [];
    if (clients.length) {
      actions.push({
        label: "bindings",
        run: () =>
          sql(
            `delete from public.persona_client_bindings where issuer=${
              literal(issuer)
            } and client_id in (${clients.map(literal).join(",")})`,
          ),
      });
    }
    if (fixture && (!success || ephemeral)) {
      actions.push({
        label: "fixture",
        run: () =>
          sql(
            `begin; delete from public.persona_perception_grants where perception_id in ('${syz}','${cry}'); delete from public.shared_event_persona_grants where shared_event_id='${event}'; delete from public.shared_event_access where shared_event_id='${event}'; delete from public.persona_perceptions where shared_event_id='${event}'; delete from public.shared_events where event_id='${event}'; commit;`,
          ),
      });
    }
    for (const client of clients) {
      actions.push({
        label: `client ${clients.indexOf(client) + 1}`,
        run: async () => {
          const response = await http(
            `/auth/v1/admin/oauth/clients/${encodeURIComponent(client)}`,
            admin,
            admin,
            "DELETE",
          );
          await response.body?.cancel();
          check(response.ok, "Fixture OAuth client cleanup failed");
        },
      });
    }
    if (!success || ephemeral) {
      for (const user of users) {
        actions.push({
          label: `account ${users.indexOf(user) + 1}`,
          run: async () => {
            const response = await http(
              `/auth/v1/admin/users/${encodeURIComponent(user.id)}`,
              admin,
              admin,
              "DELETE",
            );
            await response.body?.cancel();
            check(response.ok, "Fixture user cleanup failed");
          },
        });
      }
    }
    await finishCleanup(
      actions,
      success
        ? () => {
          console.log(
            "PASS: staging OAuth -> MCP -> PostgREST; mapping/spoof, private reads, explicit grant, revoke, provenance, account isolation, direct table deny, immutable fixture rows; cleanup completed.",
          );
          console.log(
            ephemeral
              ? "Temporary fixture and accounts removed; original staging fixture preserved. All temporary client bindings removed."
              : "Fixture retained: one draft event, two draft perceptions, synthetic accounts A/B. No Reina perception. All temporary client bindings removed.",
          );
        }
        : undefined,
    );
  }
}
if (import.meta.main) {
  try {
    await main();
  } catch (e) {
    // Never serialize request/response objects or third-party errors with secrets.
    console.error(
      `Staging smoke stopped at: ${step}. ${
        e instanceof Error &&
          /^(Fixture|Missing|MCP|Persona|Unexpected|Expected|Shared|Owner|Read|Final|RLS|Anonymous|Direct|Runtime|Legacy|Staging|Consent|Create|Refusing)/
            .test(e.message)
          ? e.message
          : "Operation failed; inspect sanitized diagnostics."
      }`,
    );
    Deno.exitCode = 1;
  }
}
