import assert from "node:assert/strict";
import { createSupabaseContext } from "@supabase/server";
import { personaReadAdapter } from "./persona_reads.ts";

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_")
    .replaceAll("=", "");
const part = (value: unknown) =>
  encode(new TextEncoder().encode(JSON.stringify(value)));
Deno.test("actual Supabase auth verifies ES256 signatures and expiry before new adapter", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicKey = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: "20000000-0000-4000-8000-000000000001",
    iss: "https://auth.example.test",
    client_id: "gemini-client",
    role: "authenticated",
    aud: "authenticated",
    iat: now,
    exp: now + 600,
  };
  const sign = async (claims: unknown, key = pair.privateKey) => {
    const data = part({ alg: "ES256", kid: "fixture-key", typ: "JWT" }) + "." +
      part(claims);
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      new TextEncoder().encode(data),
    );
    return data + "." + encode(new Uint8Array(signature));
  };
  const env = {
    url: "http://127.0.0.1:55431",
    publishableKeys: { default: "sb_publishable_fixture" },
    secretKeys: { default: "sb_secret_fixture" },
    jwks: {
      keys: [{ ...publicKey, kid: "fixture-key", alg: "ES256", use: "sig" }],
    },
  };
  const context = (token: string) =>
    createSupabaseContext(
      new Request("http://127.0.0.1:55431/functions/v1/charmaine-mcp", {
        headers: {
          Authorization: "Bearer " + token,
          "x-persona-id": "syzeline",
        },
      }),
      { auth: "user", env },
    );
  const valid = await context(
    await sign({
      ...payload,
      persona_id: "syzeline",
      user_metadata: { persona_id: "syzeline" },
    }),
  );
  assert.equal(valid.error, null);
  assert.equal(valid.data?.jwtClaims?.client_id, "gemini-client");
  const wrongKey = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  for (
    const token of [
      await sign({ ...payload, exp: now - 1 }),
      await sign(payload, wrongKey.privateKey),
      "not-a-jwt",
    ]
  ) {
    const result = await context(token);
    assert.ok(result.error);
    assert.equal(result.data, null);
  }
  // Legacy middleware intentionally stays unchanged; new tools separately
  // require audience/expiry presence. Issuer enrollment is checked by SQL.
  for (
    const claims of [{ ...payload, aud: "wrong" }, {
      ...payload,
      exp: undefined,
    }]
  ) {
    const checked = await context(await sign(claims));
    assert.ok(checked.data);
    const result = await personaReadAdapter(
      checked.data.supabase,
      checked.data.jwtClaims,
    ).context({});
    assert.equal(result.isError, true); // No network is allowed in this test.
  }
});
