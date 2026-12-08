import {
  apiHeaders,
  discovery,
  registerClient,
  type TestConfig,
} from "./oauth.ts";
import { localFetch } from "./safety.ts";

export interface RuntimeFixture {
  adminToken: string;
  clients: {
    chatgpt: string;
    antigravity: string;
    gemini: string;
    unknown: string;
  };
  tokens: {
    wrongIssuer: string;
    wrongAudience: string;
    missingExpiry: string;
    expired: string;
    badSignature: string;
  };
}
export async function bootstrapPersonaFixture(
  config: TestConfig,
  adminToken: string,
  signing: { pair: CryptoKeyPair; kid: string },
): Promise<RuntimeFixture> {
  const metadata = await discovery(config);
  const clients = {
    chatgpt: await registerClient(config, metadata),
    antigravity: await registerClient(config, metadata),
    gemini: await registerClient(config, metadata),
    unknown: await registerClient(config, metadata),
  };
  const insert = async (table: string, rows: unknown) => {
    const headers = apiHeaders(config, adminToken);
    headers.set("Content-Type", "application/json");
    const response = await localFetch(config.apiUrl + "/rest/v1/" + table, {
      method: "POST",
      headers,
      body: JSON.stringify(rows),
    });
    await response.body?.cancel();
    if (!response.ok) {
      throw new Error(
        `Local persona fixture ${table} failed (${response.status})`,
      );
    }
  };
  await insert(
    "persona_client_bindings",
    Object.entries(clients).filter(([s]) => s !== "unknown").map((
      [surface, client],
    ) => ({ issuer: metadata.issuer, client_id: client, surface_id: surface })),
  );
  const a = "40000000-0000-4000-8000-000000000001",
    b = "40000000-0000-4000-8000-000000000002";
  await insert("shared_events", [{
    event_id: a,
    factual_core:
      "Pitryan mengunjungi Electronic City SCBD pada 29 November 2026.",
    occurred_on: "2026-11-29",
    location: "Electronic City SCBD",
    participants: ["Pitryan"],
  }, {
    event_id: b,
    factual_core: "Synthetic account B private event",
    occurred_on: null,
    location: null,
    participants: [],
  }]);
  await insert("persona_perceptions", [
    {
      perception_id: "50000000-0000-4000-8000-000000000001",
      shared_event_id: a,
      persona_id: "syzeline",
      interpretation: "Aku ingin mendengar ceritanya sebelum menilai maknanya.",
    },
    {
      perception_id: "50000000-0000-4000-8000-000000000002",
      shared_event_id: a,
      persona_id: "cryavelle",
      interpretation:
        "Catatan ini belum cukup untuk menyimpulkan tujuan atau keputusan Pitryan.",
    },
    {
      perception_id: "50000000-0000-4000-8000-000000000003",
      shared_event_id: b,
      persona_id: "cryavelle",
      interpretation: "Synthetic account B interpretation",
    },
  ]);
  await insert("shared_event_access", [{
    shared_event_id: a,
    owner_issuer: metadata.issuer,
    owner_subject_id: config.users.a.id,
  }, {
    shared_event_id: b,
    owner_issuer: metadata.issuer,
    owner_subject_id: config.users.b.id,
  }]);
  await insert("shared_event_persona_grants", [
    { shared_event_id: a, persona_id: "syzeline" },
    { shared_event_id: a, persona_id: "cryavelle" },
    { shared_event_id: b, persona_id: "cryavelle" },
  ]);
  const encode = (v: Uint8Array) =>
    btoa(String.fromCharCode(...v)).replaceAll("+", "-").replaceAll("/", "_")
      .replaceAll("=", "");
  const part = (v: unknown) =>
    encode(new TextEncoder().encode(JSON.stringify(v)));
  const now = Math.floor(Date.now() / 1000);
  const base = {
    iss: metadata.issuer,
    sub: config.users.a.id,
    client_id: clients.gemini,
    role: "authenticated",
    aud: "authenticated",
    iat: now,
    exp: now + 3600,
  };
  const sign = async (
    extra: Record<string, unknown>,
    key = signing.pair.privateKey,
  ) => {
    const body = part({ alg: "ES256", kid: signing.kid, typ: "JWT" }) + "." +
      part({ ...base, ...extra });
    return body + "." +
      encode(
        new Uint8Array(
          await crypto.subtle.sign(
            { name: "ECDSA", hash: "SHA-256" },
            key,
            new TextEncoder().encode(body),
          ),
        ),
      );
  };
  const wrong = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  return {
    adminToken,
    clients,
    tokens: {
      wrongIssuer: await sign({ iss: "https://wrong.example.invalid" }),
      wrongAudience: await sign({ aud: "wrong" }),
      missingExpiry: await sign({ exp: undefined }),
      expired: await sign({ exp: now - 60 }),
      badSignature: await sign({}, wrong.privateKey),
    },
  };
}
