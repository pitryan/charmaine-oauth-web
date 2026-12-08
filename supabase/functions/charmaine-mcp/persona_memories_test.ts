import assert from "node:assert/strict";
import { personaMemoryAdapter } from "./persona_memories.ts";

const sub = "20000000-0000-4000-8000-000000000001";
const iss = "https://auth.example.test";
const clientId = "antigravity-client";
const eventId = "40000000-0000-4000-8000-000000000001";

const claims = () => ({
  sub,
  iss,
  client_id: clientId,
  role: "authenticated",
  aud: "authenticated",
  exp: Math.floor(Date.now() / 1000) + 600,
});

const reinaCaller = {
  subject_id: sub,
  issuer: iss,
  client_id: clientId,
  surface_id: "antigravity",
  persona_id: "reina",
  access_scope: "multi_persona:read",
};

Deno.test("personaMemoryAdapter enforces caller verification, category normalization, and semantic presentation", async () => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const supabase = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      if (fn === "runtime_create_my_memory") {
        return Promise.resolve({
          data: {
            status: "ok",
            caller: reinaCaller,
            replayed: false,
            memory: {
              memory_key: args.p_memory_key,
              owner_persona_id: "reina",
              shared_event_id: args.p_shared_event_id,
              title: args.p_title,
              canon_status: "draft",
              created_at: "2026-12-08T05:00:00Z",
            },
          },
          error: null,
        }) as never;
      }
      if (fn === "runtime_list_my_memories") {
        return Promise.resolve({
          data: {
            status: "ok",
            caller: reinaCaller,
            count: 1,
            total: 1,
            offset: 0,
            memories: [{
              memory_key: "mem_1",
              owner_persona_id: "reina",
              shared_event_id: eventId,
              title: "Catatan Pribadi Reina",
              memory_text:
                "Sore yang tenang sambil meninjau arsitektur Constellia.",
              category: "hal_kecil_yang_membekas",
              canon_status: "draft",
              clarity: "clear",
              importance: 4,
              details: {
                memory_type: "event",
                factual_core: [
                  "Reina meninjau arsitektur Constellia pada 8 Desember 2026",
                ],
                continuity_mode: "shared_experience",
                temporal_precision: "day",
                occurred_on: "2026-12-08",
                uncertain_fields: [],
                idempotency_key: "hidden-key",
                request_hash: "hidden-hash",
              },
            }],
          },
          error: null,
        }) as never;
      }
      return Promise.resolve({ data: null, error: null }) as never;
    },
  };

  const adapter = personaMemoryAdapter(supabase as never, claims());
  const created = await adapter.createMyMemory({
    idempotency_key: "70000000-0000-4000-8000-000000000001",
    title: "Catatan Pribadi Reina",
    memory_text: "Sore yang tenang sambil meninjau arsitektur Constellia.",
    category: "Momen-Kecil",
    factual_core: ["Reina meninjau arsitektur Constellia pada 8 Desember 2026"],
    continuity_mode: "shared_experience",
    temporal_precision: "day",
    occurred_on: "2026-12-08",
    uncertain_fields: [],
    shared_event_id: eventId,
  });
  assert.equal(created.isError, undefined);
  assert.equal(calls[0].args.p_category, "hal_kecil_yang_membekas");

  const listed = await adapter.listMyMemories({ category: "hal kecil" });
  assert.equal(listed.isError, undefined);
  assert.equal(calls[1].args.p_category, "hal_kecil_yang_membekas");
  const parsed = JSON.parse(listed.content[0].text);
  assert.equal(parsed.kind, "my_memory_list");
  assert.equal(parsed.memories[0].owner_persona_id, "reina");
  assert.equal(parsed.memories[0].shared_event_id, eventId);
  assert.equal(parsed.memories[0].occurred_on, "2026-12-08");
  assert.equal("idempotency_key" in parsed.memories[0], false);
  assert.equal("request_hash" in parsed.memories[0], false);

  // Cross-persona leak simulation must be blocked by the adapter.
  const leakingAdapter = personaMemoryAdapter({
    rpc() {
      return Promise.resolve({
        data: {
          status: "ok",
          caller: reinaCaller,
          count: 1,
          memories: [{
            memory_key: "mem_leak",
            owner_persona_id: "syzeline",
            title: "Milik Syzeline",
            memory_text: "Rahasia",
            details: {},
          }],
        },
        error: null,
      }) as never;
    },
  } as never, claims());
  const blocked = await leakingAdapter.searchMyMemories({ query: "Rahasia" });
  assert.equal(blocked.isError, true);
});
