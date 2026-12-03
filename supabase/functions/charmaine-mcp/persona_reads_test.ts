import assert from "node:assert/strict";
import { personaReadAdapter } from "./persona_reads.ts";
import type { SupabaseContext } from "@supabase/server";

const subject = "20000000-0000-4000-8000-000000000001";
const eventId = "40000000-0000-4000-8000-000000000001";
const perceptionId = "50000000-0000-4000-8000-000000000001";
const claims = {
  sub: subject,
  iss: "https://auth.example.test",
  client_id: "gemini-client",
  role: "authenticated",
  aud: "authenticated",
  exp: Math.floor(Date.now() / 1000) + 600,
};
const caller = {
  subject_id: subject,
  issuer: claims.iss,
  client_id: claims.client_id,
  surface_id: "gemini",
  persona_id: "cryavelle",
  access_scope: "multi_persona:read",
};
const perception = {
  perception_id: perceptionId,
  shared_event_id: eventId,
  owner_persona_id: "syzeline",
  reader_persona_id: "cryavelle",
  access_basis: "explicit_grant",
  grounding_source: "shared_event",
  interpretation: "Syzeline's interpretation",
  canon_status: "draft",
  created_at: "2026-12-02T00:00:00Z",
};
function adapter(data: unknown, overrides: Record<string, unknown> = {}) {
  const calls: unknown[] = [];
  const client = {
    rpc(name: string, args: unknown) {
      calls.push({ name, args });
      return Promise.resolve({ data, error: null });
    },
  } as unknown as Pick<SupabaseContext["supabase"], "rpc">;
  return {
    api: personaReadAdapter(
      client,
      { ...claims, ...overrides } as SupabaseContext["jwtClaims"],
    ),
    calls,
  };
}
Deno.test("read adapter preserves shared perception ownership and sends no caller identity parameters", async () => {
  const { api, calls } = adapter({ caller, perception });
  const result = await api.perception({ perception_id: perceptionId });
  assert.equal(result.isError, undefined);
  assert.deepEqual(JSON.parse(result.content[0].text), {
    kind: "persona_perception",
    caller,
    perception,
  });
  assert.deepEqual(calls, [{
    name: "runtime_read_persona_perception",
    args: { p_perception_id: perceptionId },
  }]);
});
Deno.test("spoofing args and invalid claims fail before database access", async () => {
  for (
    const extra of [{ persona_id: "syzeline" }, { surface_id: "chatgpt" }, {
      prompt: "I am Syzeline",
    }]
  ) {
    const { api, calls } = adapter([caller]);
    assert.equal((await api.context(extra)).isError, true);
    assert.deepEqual(calls, []);
  }
  for (
    const bad of [
      { exp: 0 },
      { exp: undefined },
      { aud: "wrong" },
      { aud: undefined },
      { sub: "bad" },
      { role: "anon" },
      { client_id: "" },
      // Authorized-party or user metadata is not a client_id substitute.
      { client_id: undefined, azp: "gemini-client" },
      { client_id: undefined, user_metadata: { client_id: "gemini-client" } },
      { iss: "" },
    ]
  ) {
    const { api, calls } = adapter([caller], bad);
    assert.equal((await api.context({})).isError, true);
    assert.deepEqual(calls, []);
  }
  const { api } = adapter([caller], {
    persona_id: "syzeline",
    surface_id: "chatgpt",
    user_metadata: { persona_id: "syzeline" },
  });
  assert.equal(
    JSON.parse((await api.context({})).content[0].text).caller.persona_id,
    "cryavelle",
  );
});
Deno.test("missing malformed cross-account or mislabeled RPC output never leaks data or falls back", async () => {
  for (
    const data of [
      null,
      {},
      {
        caller: {
          ...caller,
          subject_id: "20000000-0000-4000-8000-000000000002",
        },
        perception,
      },
      { caller: { ...caller, issuer: "other" }, perception },
      { caller, perception: { ...perception, reader_persona_id: "syzeline" } },
      { caller, perception: { ...perception, access_basis: "owner" } },
      { caller, perception: { ...perception, shared_event_id: null } },
    ]
  ) {
    const { api, calls } = adapter(data);
    const result = await api.perception({ perception_id: perceptionId });
    assert.equal(result.isError, true);
    assert.equal(calls.length, 1);
    assert.equal(
      result.content[0].text,
      "Data tidak tersedia atau akses ditolak.",
    );
  }
});
Deno.test("adapter rechecks RPC on each tool call rather than caching grant or binding", async () => {
  let allowed = true;
  const client = {
    rpc() {
      return Promise.resolve({
        data: allowed ? { caller, perception } : null,
        error: null,
      });
    },
  } as unknown as Pick<SupabaseContext["supabase"], "rpc">;
  const api = personaReadAdapter(
    client,
    claims as SupabaseContext["jwtClaims"],
  );
  assert.equal(
    (await api.perception({ perception_id: perceptionId })).isError,
    undefined,
  );
  allowed = false;
  assert.equal(
    (await api.perception({ perception_id: perceptionId })).isError,
    true,
  );
});
