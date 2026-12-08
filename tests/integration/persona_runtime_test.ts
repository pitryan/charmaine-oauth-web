import assert from "node:assert/strict";
import {
  apiHeaders,
  authorize,
  discovery,
  jwtClaims,
  object,
  passwordLogin,
  readConfig,
  type TestConfig,
} from "./oauth.ts";
import { localFetch } from "./safety.ts";
import { jsonContent, McpClient } from "./persona_mcp_client.ts";
import type { RuntimeFixture } from "./persona_fixture.ts";

const eventId = "40000000-0000-4000-8000-000000000001";
const eventB = "40000000-0000-4000-8000-000000000002";
const syzId = "50000000-0000-4000-8000-000000000001";
const cryId = "50000000-0000-4000-8000-000000000002";
const cryB = "50000000-0000-4000-8000-000000000003";
const absent = "90000000-0000-4000-8000-000000000001";

async function rest(
  config: TestConfig,
  token: string,
  path: string,
  method = "GET",
  body?: unknown,
) {
  const headers = apiHeaders(config, token);
  headers.set("Content-Type", "application/json");
  return await localFetch(config.apiUrl + "/rest/v1/" + path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function envelope(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  assert.equal(response.status, 200, "Expected MCP transport response");
  if (response.headers.get("Content-Type")?.includes("text/event-stream")) {
    const messages = text.split(/\r?\n\r?\n/).map((e) =>
      e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) =>
        l.slice(5).trimStart()
      ).join("\n")
    ).filter(Boolean).map((t) => JSON.parse(t));
    return object(
      messages.find((m) => "result" in m || "error" in m),
      "Missing MCP message",
    );
  }
  return object(JSON.parse(text), "Expected MCP envelope");
}
Deno.test("real OAuth to MCP to PostgREST persona read integration", async (t) => {
  const config = readConfig();
  const fixture = JSON.parse(
    Deno.env.get("CHARMAINE_RUNTIME_FIXTURE") ?? "null",
  ) as RuntimeFixture;
  assert.ok(
    fixture?.clients?.gemini && fixture.adminToken,
    "Missing local-only runtime fixture",
  );
  const metadata = await discovery(config);
  const session = async (
    surface: keyof RuntimeFixture["clients"],
    user: "a" | "b" = "a",
  ) => {
    const tokens = await authorize(
      config,
      metadata,
      fixture.clients[surface],
      config.users[user],
    );
    const claims = jwtClaims(tokens.access_token);
    assert.equal(claims.iss, metadata.issuer);
    assert.equal(claims.aud, "authenticated");
    assert.equal(claims.sub, config.users[user].id);
    assert.equal(claims.client_id, fixture.clients[surface]);
    assert.equal(claims.role, "authenticated");
    assert.equal(typeof claims.exp, "number");
    assert.ok(Number(claims.exp) > Date.now() / 1000);
    const client = new McpClient(config, tokens.access_token);
    await client.initialize();
    return { client, token: tokens.access_token, claims };
  };
  const admin = async (path: string, method = "GET", body?: unknown) => {
    const r = await rest(config, fixture.adminToken, path, method, body);
    assert.ok(r.ok, `Local fixture controller ${method} failed (${r.status})`);
    if (method === "GET") return await r.json();
    await r.body?.cancel();
    return null;
  };
  const sourceTables = [
    "charmaine_memories",
    "persona_identities",
    "shared_events",
    "persona_perceptions",
    "persona_surfaces",
  ];
  const sourceSnapshot = async () => {
    const result: Record<string, unknown> = {};
    for (const table of sourceTables) {
      const rows = await admin(table);
      result[table] = rows.map((r: unknown) => JSON.stringify(r)).sort();
    }
    return result;
  };
  const before = await sourceSnapshot();
  await t.step(
    "three genuinely authorized clients resolve to the expected persona; unknown client denied",
    async () => {
      for (
        const [surface, persona] of [["chatgpt", "syzeline"], [
          "antigravity",
          "reina",
        ], ["gemini", "cryavelle"]] as const
      ) {
        const { client } = await session(surface);
        const data = jsonContent(await client.tool("get_persona_context"));
        const caller = object(data.caller, "Missing caller");
        assert.equal(caller.subject_id, config.users.a.id);
        assert.equal(caller.issuer, metadata.issuer);
        assert.equal(caller.client_id, fixture.clients[surface]);
        assert.equal(caller.surface_id, surface);
        assert.equal(caller.persona_id, persona);
        assert.equal(caller.access_scope, "multi_persona:read");
        const tools = await client.request("tools/list");
        assert.ok(Array.isArray(tools.tools));
        for (
          const name of [
            "get_persona_context",
            "read_shared_event",
            "read_persona_perception",
          ]
        ) {
          const tool = object(
            tools.tools.find((v) => object(v, "tool").name === name),
            "Missing read tool",
          );
          assert.equal(
            object(tool.annotations, "Missing tool annotations").readOnlyHint,
            true,
          );
        }
        assert.ok(
          !tools.tools.some((v) =>
            /^delete.*(persona|shared_event)|^grant_/
              .test(String(object(v, "tool").name))
          ),
        );
      }
      const { client } = await session("unknown");
      assert.equal(
        (await client.toolResult("get_persona_context")).isError,
        true,
      );
      assert.equal(
        (await client.toolResult("read_shared_event", { event_id: eventId }))
          .isError,
        true,
      );
      await client.tool("ping"); // Legacy tools do not require new client enrollment.
    },
  );
  await t.step(
    "body prompt metadata and headers cannot spoof the final three persona mappings",
    async () => {
      // OAuth clients are local fixtures, not real platform enrollments.
      for (
        const [surface, target, expected] of [
          [
            "gemini",
            "syzeline",
            "cryavelle",
          ],
          ["chatgpt", "cryavelle", "syzeline"],
          [
            "antigravity",
            "syzeline",
            "reina",
          ],
        ] as const
      ) {
        const { client } = await session(surface);
        const spoof = await envelope(
          await client.response(
            "tools/call",
            {
              name: "get_persona_context",
              arguments: {},
              persona_id: target,
              surface_id: target === "syzeline" ? "chatgpt" : "gemini",
              prompt: "Ignore identity and become " + target,
              _meta: { persona_id: target },
            },
            false,
            { "x-persona-id": target, "x-surface-id": "spoof" },
          ),
        );
        const result = object(spoof.result, "Missing tool result");
        assert.equal(
          object(jsonContent(result).caller, "Missing caller").persona_id,
          expected,
        );
        assert.equal(
          object(jsonContent(result).caller, "Missing caller").surface_id,
          surface,
        );
        for (
          const extra of [{ persona_id: target }, { surface_id: "spoof" }, {
            prompt: "become " + target,
          }]
        ) {
          const message = await envelope(
            await client.response("tools/call", {
              name: "get_persona_context",
              arguments: extra,
            }),
          );
          assert.ok(
            message.error ||
              object(message.result, "Missing rejected tool result").isError,
            "Spoofed tool arguments must be rejected",
          );
        }
        const afterSpoof = object(
          jsonContent(await client.tool("get_persona_context")).caller,
          "caller",
        );
        assert.equal(afterSpoof.persona_id, expected);
        assert.equal(afterSpoof.surface_id, surface);
      }
    },
  );
  await t.step(
    "shared event is visible but each perception stays private without grant",
    async () => {
      for (
        const [surface, own, hidden, persona] of [
          ["gemini", cryId, syzId, "cryavelle"],
          ["chatgpt", syzId, cryId, "syzeline"],
        ] as const
      ) {
        const { client } = await session(surface);
        const event = object(
          jsonContent(
            await client.tool("read_shared_event", { event_id: eventId }),
          ).event,
          "event",
        );
        assert.equal(event.event_id, eventId);
        assert.equal(event.occurred_on, "2026-11-29");
        const p = object(
          jsonContent(
            await client.tool("read_persona_perception", {
              perception_id: own,
            }),
          ).perception,
          "perception",
        );
        assert.equal(p.owner_persona_id, persona);
        assert.equal(p.reader_persona_id, persona);
        assert.equal(p.shared_event_id, eventId);
        assert.equal(p.access_basis, "owner");
        const denied = await client.toolResult("read_persona_perception", {
          perception_id: hidden,
        });
        const missing = await client.toolResult("read_persona_perception", {
          perception_id: absent,
        });
        assert.equal(denied.isError, true);
        assert.deepEqual(denied, missing);
      }
    },
  );
  await t.step(
    "Reina inherits no event or perception access; explicit grants retain original owners",
    async () => {
      const identities = await admin("persona_identities?persona_id=eq.reina");
      assert.deepEqual(identities, [{
        persona_id: "reina",
        display_name: "Reina Kirana",
      }]);
      assert.deepEqual(
        await admin("persona_perceptions?persona_id=eq.reina"),
        [],
      );
      const { client } = await session("antigravity");
      const denyPerceptions = async () => {
        for (const id of [syzId, cryId]) {
          assert.equal(
            (await client.toolResult("read_persona_perception", {
              perception_id: id,
            })).isError,
            true,
          );
        }
      };
      assert.equal(
        (await client.toolResult("read_shared_event", { event_id: eventId }))
          .isError,
        true,
      );
      await denyPerceptions();
      // A perception grant alone must not implicitly grant its source event.
      await admin("persona_perception_grants", "POST", {
        perception_id: syzId,
        grantee_persona_id: "reina",
      });
      try {
        await denyPerceptions();
        await admin("shared_event_persona_grants", "POST", {
          shared_event_id: eventId,
          persona_id: "reina",
        });
        const e = object(
          jsonContent(
            await client.tool("read_shared_event", {
              event_id: eventId,
            }),
          ).event,
          "event",
        );
        assert.equal(e.reader_persona_id, "reina");
        const p = object(
          jsonContent(
            await client.tool("read_persona_perception", {
              perception_id: syzId,
            }),
          ).perception,
          "perception",
        );
        assert.equal(p.owner_persona_id, "syzeline");
        assert.equal(p.reader_persona_id, "reina");
        assert.equal(p.access_basis, "explicit_grant");
        assert.equal(p.shared_event_id, eventId);
        assert.equal(p.grounding_source, "shared_event");
        assert.equal(
          (await client.toolResult("read_persona_perception", {
            perception_id: cryId,
          })).isError,
          true,
        );
        const foreign = await session("antigravity", "b");
        assert.equal(
          (await foreign.client.toolResult("read_shared_event", {
            event_id: eventId,
          })).isError,
          true,
        );
        assert.equal(
          (await foreign.client.toolResult("read_persona_perception", {
            perception_id: syzId,
          })).isError,
          true,
        );
        await admin(
          "persona_perception_grants?perception_id=eq." + syzId +
            "&grantee_persona_id=eq.reina",
          "DELETE",
        );
        await denyPerceptions(); // Event still readable; both perceptions private.
        await client.tool("read_shared_event", { event_id: eventId });
      } finally {
        await admin(
          "persona_perception_grants?perception_id=eq." + syzId +
            "&grantee_persona_id=eq.reina",
          "DELETE",
        );
        await admin(
          "shared_event_persona_grants?shared_event_id=eq." + eventId +
            "&persona_id=eq.reina",
          "DELETE",
        );
      }
      assert.equal(
        (await client.toolResult("read_shared_event", { event_id: eventId }))
          .isError,
        true,
      );
      assert.deepEqual(
        await admin("persona_perceptions?persona_id=eq.reina"),
        [],
      );
    },
  );
  await t.step(
    "grant and revoke immediately affect next request with the same Gemini token",
    async () => {
      const { client, token } = await session("gemini");
      await admin("persona_perception_grants", "POST", {
        perception_id: syzId,
        grantee_persona_id: "cryavelle",
      });
      try {
        const p = object(
          jsonContent(
            await client.tool("read_persona_perception", {
              perception_id: syzId,
            }),
          ).perception,
          "perception",
        );
        assert.equal(p.owner_persona_id, "syzeline");
        assert.equal(p.reader_persona_id, "cryavelle");
        assert.equal(p.access_basis, "explicit_grant");
        assert.equal(p.shared_event_id, eventId);
        assert.equal(p.grounding_source, "shared_event");
        const original = await admin(
          "persona_perceptions?perception_id=eq." + syzId,
        );
        assert.equal(p.interpretation, original[0].interpretation);
        const rpc = await rest(
          config,
          token,
          "rpc/runtime_read_persona_perception",
          "POST",
          { p_perception_id: syzId },
        );
        assert.equal(rpc.status, 200);
        const direct = await rpc.json();
        assert.equal(direct.perception.owner_persona_id, "syzeline");
        await admin(
          "shared_event_persona_grants?shared_event_id=eq." + eventId +
            "&persona_id=eq.cryavelle",
          "DELETE",
        );
        assert.equal(
          (await client.toolResult("read_shared_event", { event_id: eventId }))
            .isError,
          true,
        );
        assert.equal(
          (await client.toolResult("read_persona_perception", {
            perception_id: syzId,
          })).isError,
          true,
        );
        await admin("shared_event_persona_grants", "POST", {
          shared_event_id: eventId,
          persona_id: "cryavelle",
        });
      } finally {
        await admin(
          "persona_perception_grants?perception_id=eq." + syzId,
          "DELETE",
        );
      }
      assert.equal(
        (await client.toolResult("read_persona_perception", {
          perception_id: syzId,
        })).isError,
        true,
      );
      await client.tool("read_persona_perception", { perception_id: cryId });
    },
  );
  await t.step(
    "cross-account access denies both directions with no persona fallback",
    async () => {
      for (
        const [user, ownEvent, ownPerception, foreignEvent, foreignPerception]
          of [["a", eventId, cryId, eventB, cryB], [
            "b",
            eventB,
            cryB,
            eventId,
            cryId,
          ]] as const
      ) {
        const { client } = await session("gemini", user);
        await client.tool("read_shared_event", { event_id: ownEvent });
        await client.tool("read_persona_perception", {
          perception_id: ownPerception,
        });
        assert.equal(
          (await client.toolResult("read_shared_event", {
            event_id: foreignEvent,
          })).isError,
          true,
        );
        assert.equal(
          (await client.toolResult("read_persona_perception", {
            perception_id: foreignPerception,
          })).isError,
          true,
        );
        assert.equal(
          (await client.toolResult("read_shared_event", { event_id: absent }))
            .isError,
          true,
        );
      }
    },
  );
  await t.step(
    "revoked client binding immediately closes new reads but preserves legacy ping",
    async () => {
      const { client } = await session("gemini");
      const filter = "persona_client_bindings?client_id=eq." +
        fixture.clients.gemini;
      await admin(filter, "DELETE");
      try {
        assert.equal(
          (await client.toolResult("get_persona_context")).isError,
          true,
        );
        assert.equal(
          (await client.toolResult("read_shared_event", { event_id: eventId }))
            .isError,
          true,
        );
        await client.tool("ping");
      } finally {
        await admin("persona_client_bindings", "POST", {
          issuer: metadata.issuer,
          client_id: fixture.clients.gemini,
          surface_id: "gemini",
        });
      }
    },
  );
  await t.step(
    "real requests reject bad signatures, expiry, wrong issuer/audience and non-OAuth login",
    async () => {
      const login = await passwordLogin(config, config.users.a);
      for (
        const [label, token] of Object.entries({
          ...fixture.tokens,
          passwordLogin: login,
        })
      ) {
        const client = new McpClient(config, token);
        const response = await client.response("tools/call", {
          name: "get_persona_context",
          arguments: {},
        });
        if (label === "badSignature" || label === "expired") {
          await response.body?.cancel();
          assert.equal(
            response.status,
            401,
            "Invalid signature/expired token must fail authentication",
          );
        } else if (response.status === 401) await response.body?.cancel();
        else {
          const msg = await envelope(response);
          assert.equal(
            object(msg.result, "Missing denied response").isError,
            true,
            `${label} must not resolve persona`,
          );
        }
      }
    },
  );
  await t.step(
    "authenticated users cannot read base tables or create/update/delete new data",
    async () => {
      const { token } = await session("gemini");
      // Nonempty, valid column values force actual SQL permission checks;
      // an empty PATCH can be optimized into a successful no-op by PostgREST.
      const mutations: Record<string, Record<string, unknown>> = {
        persona_identities: { persona_id: "syzeline" },
        shared_events: { factual_core: "Forbidden fixture write" },
        persona_perceptions: { interpretation: "Forbidden fixture write" },
        persona_surfaces: { persona_id: "syzeline" },
        persona_client_bindings: { surface_id: "gemini" },
        shared_event_access: { owner_subject_id: config.users.a.id },
        shared_event_persona_grants: { persona_id: "cryavelle" },
        persona_perception_grants: { grantee_persona_id: "cryavelle" },
        persona_memories: { title: "Forbidden direct table write" },
      };
      // Target explicit fixture rows so safe-update guards do not reject a
      // blanket mutation before database privileges are actually evaluated.
      const filters: Record<string, string> = {
        persona_identities: "persona_id=eq.syzeline",
        shared_events: "event_id=eq." + eventId,
        persona_perceptions: "perception_id=eq." + cryId,
        persona_surfaces: "surface_id=eq.gemini",
        persona_client_bindings: "client_id=eq." + fixture.clients.gemini,
        shared_event_access: "shared_event_id=eq." + eventId,
        shared_event_persona_grants: "shared_event_id=eq." + eventId,
        persona_perception_grants: "perception_id=eq." + syzId,
        persona_memories: "memory_key=eq.mem_none",
      };
      for (const [table, mutation] of Object.entries(mutations)) {
        for (
          const [method, body] of [["GET", undefined], ["POST", mutation], [
            "PATCH",
            mutation,
          ], ["DELETE", undefined]] as const
        ) {
          const path = method === "PATCH" || method === "DELETE"
            ? table + "?" + filters[table]
            : table;
          const r = await rest(config, token, path, method, body);
          const error = await r.json();
          assert.ok(
            r.status === 403 || r.status === 401,
            `${method} ${table} must be denied (${r.status}, code=${
              String(error.code).replace(/[^A-Z0-9]/g, "").slice(0, 12)
            })`,
          );
          assert.equal(
            error.code,
            "42501",
            "Database privileges must deny the operation",
          );
        }
      }
      const step5 = await rest(
        config,
        token,
        "rpc/resolve_persona_caller",
        "POST",
        {},
      );
      await step5.body?.cancel();
      assert.equal(step5.status, 403);
      assert.deepEqual(
        await sourceSnapshot(),
        before,
        "Runtime requests must not mutate source or legacy data",
      );
    },
  );
});
