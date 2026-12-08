import assert from "node:assert/strict";
import {
  guardSyzelineLegacyTool,
  type LegacyGuardClient,
} from "./legacy_guard.ts";

const sub = "20000000-0000-4000-8000-000000000001";
const iss = "https://auth.example.test";

function validClaims(client_id = "chatgpt-client") {
  return {
    sub,
    iss,
    client_id,
    role: "authenticated",
    aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 600,
  };
}

function mockRpc(persona_id: string | null, client_id = "chatgpt-client") {
  let called = 0;
  const client: LegacyGuardClient = {
    rpc(fn: string) {
      called++;
      assert.equal(fn, "runtime_persona_caller");
      if (!persona_id) {
        return Promise.resolve({ data: [], error: null }) as never;
      }
      return Promise.resolve({
        data: [{
          subject_id: sub,
          issuer: iss,
          client_id,
          surface_id: persona_id === "syzeline" ? "chatgpt" : "antigravity",
          persona_id,
          access_scope: "multi_persona:read",
        }],
        error: null,
      }) as never;
    },
  };
  return { client, getCalls: () => called };
}

Deno.test("legacy guard allows bound syzeline caller and denies non-syzeline or unbound callers", async () => {
  let handlerRuns = 0;
  const okMock = mockRpc("syzeline", "chatgpt-client");
  const okResult = await guardSyzelineLegacyTool(
    okMock.client,
    validClaims("chatgpt-client"),
    () => {
      handlerRuns++;
      return { content: [{ type: "text", text: "ok" }] };
    },
  );
  assert.equal(okResult.isError, undefined);
  assert.equal(handlerRuns, 1);

  for (const deniedPersona of ["reina", "cryavelle", null] as const) {
    const mock = mockRpc(deniedPersona, "other-client");
    const res = await guardSyzelineLegacyTool(
      mock.client,
      validClaims("other-client"),
      () => {
        handlerRuns++;
        return { content: [{ type: "text", text: "should-not-run" }] };
      },
    );
    assert.equal(res.isError, true);
    assert.equal(handlerRuns, 1);
  }

  // Mismatched client_id between JWT claims and RPC output must also be denied.
  const mismatch = mockRpc("syzeline", "different-client");
  const mismatchRes = await guardSyzelineLegacyTool(
    mismatch.client,
    validClaims("chatgpt-client"),
    () => {
      handlerRuns++;
      return { content: [{ type: "text", text: "should-not-run" }] };
    },
  );
  assert.equal(mismatchRes.isError, true);
  assert.equal(handlerRuns, 1);
});
