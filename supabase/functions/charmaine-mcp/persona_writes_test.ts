import assert from "node:assert/strict";
import { personaWriteAdapter } from "./persona_writes.ts";

const sub = "11111111-1111-4111-8111-111111111111";
const iss = "https://auth.example.test";
const cid = "client-antigravity";
const eventId = "22222222-2222-4222-8222-222222222222";

const claims = {
  sub,
  iss,
  client_id: cid,
  role: "authenticated",
  aud: "authenticated",
  exp: Math.floor(Date.now() / 1000) + 600,
};

const caller = {
  subject_id: sub,
  issuer: iss,
  client_id: cid,
  surface_id: "antigravity",
  persona_id: "reina",
  access_scope: "multi_persona:read" as const,
};

Deno.test("personaWriteAdapter: rejects expired claims and spoofed caller fields", async () => {
  const expiredAdapter = personaWriteAdapter(
    {
      rpc: () => Promise.resolve({ data: null, error: null }),
    } as never,
    { ...claims, exp: Math.floor(Date.now() / 1000) - 10 },
  );
  const expiredRes = await expiredAdapter.listEvents({});
  assert.equal(expiredRes.isError, true);

  // Extra impersonation argument rejected by strict Zod schema.
  const okAdapter = personaWriteAdapter(
    {
      rpc: () => Promise.resolve({ data: null, error: null }),
    } as never,
    claims,
  );
  const spoofRes = await okAdapter.createEvent({
    factual_core: "Test",
    persona_id: "syzeline",
  });
  assert.equal(spoofRes.isError, true);
});

Deno.test("personaWriteAdapter: surfaces version_conflict and consensus_pending safely", async () => {
  const conflictAdapter = personaWriteAdapter(
    {
      rpc: (name: string) => {
        if (name === "runtime_update_shared_event") {
          return Promise.resolve({
            data: { status: "version_conflict", caller, current_version: 3 },
            error: null,
          });
        }
        if (name === "runtime_canonize_shared_event") {
          return Promise.resolve({
            data: {
              status: "consensus_pending",
              caller,
              current_version: 3,
              required_approvers: ["reina", "syzeline"],
              approved_by: ["reina"],
              pending_approvers: ["syzeline"],
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      },
    } as never,
    claims,
  );

  const conflict = await conflictAdapter.updateEvent({
    event_id: eventId,
    expected_version: 2,
    factual_core: "Updated fact",
  });
  assert.equal(conflict.isError, true);
  assert.match(conflict.content[0].text, /versi saat ini: 3/);

  const pending = await conflictAdapter.canonizeEvent({
    event_id: eventId,
    expected_version: 3,
    confirmation: "JADIKAN CANON",
  });
  assert.equal(pending.isError, true);
  assert.match(pending.content[0].text, /Menunggu persetujuan: syzeline/);

  const removalDeniedAdapter = personaWriteAdapter(
    {
      rpc: () =>
        Promise.resolve({
          data: {
            status: "required_approver_removal_denied",
            caller,
            blocked_personas: ["syzeline"],
          },
          error: null,
        }),
    } as never,
    claims,
  );
  const removalDenied = await removalDeniedAdapter.updateEvent({
    event_id: eventId,
    expected_version: 1,
    required_approvers: ["reina"],
  });
  assert.equal(removalDenied.isError, true);
  assert.match(removalDenied.content[0].text, /syzeline/);
});

Deno.test("personaWriteAdapter: rejects mismatched subject from RPC response", async () => {
  const mismatchAdapter = personaWriteAdapter(
    {
      rpc: () =>
        Promise.resolve({
          data: {
            caller: {
              ...caller,
              subject_id: "99999999-9999-4999-8999-999999999999",
            },
            total: 0,
            events: [],
          },
          error: null,
        }),
    } as never,
    claims,
  );
  const res = await mismatchAdapter.listEvents({});
  assert.equal(res.isError, true);
});
