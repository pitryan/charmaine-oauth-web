import { z } from "zod";
import type { SupabaseContext } from "@supabase/server";

const verifiedClaimsSchema = z.object({
  sub: z.string().uuid(),
  iss: z.string().min(1).max(2048),
  client_id: z.string().min(1).max(512),
  role: z.literal("authenticated"),
  exp: z.number().finite(),
  aud: z.union([
    z.literal("authenticated"),
    z.array(z.string()).refine((a) => a.includes("authenticated")),
  ]),
});

const identifier = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const nonBlankText = (max: number) =>
  z.string().trim().min(1).max(max).refine(
    (v) => !/^\s*$/.test(v),
    "Teks tidak boleh kosong.",
  );
const dateStringSchema = z.string().regex(
  /^\d{4}-\d{2}-\d{2}$/,
  "Tanggal harus berformat YYYY-MM-DD.",
);
const assuranceSchema = z.enum(["persona_reported", "web_verified"]).nullable();

const callerSchema = z.object({
  subject_id: z.string().uuid(),
  issuer: z.string(),
  client_id: z.string(),
  surface_id: identifier,
  persona_id: identifier,
  access_scope: z.literal("multi_persona:read"),
}).strict();

const sharedEventStep8Schema = z.object({
  event_id: z.string().uuid(),
  factual_core: z.string(),
  occurred_on: z.string().nullable(),
  location: z.string().nullable(),
  participants: z.array(z.string()),
  canon_status: z.enum(["draft", "canon"]),
  version: z.number().int().min(1),
  created_by_persona_id: identifier.nullable(),
  updated_by_persona_id: identifier.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  canonized_at: z.string().nullable(),
  canon_assurance: assuranceSchema,
  required_approvers: z.array(identifier),
  approved_by_for_current_version: z.array(identifier),
  reader_persona_id: identifier,
}).strict();

const perceptionStep8Schema = z.object({
  perception_id: z.string().uuid(),
  shared_event_id: z.string().uuid(),
  owner_persona_id: identifier,
  reader_persona_id: identifier,
  access_basis: z.enum(["owner", "explicit_grant"]),
  grounding_source: z.literal("shared_event"),
  interpretation: z.string(),
  canon_status: z.enum(["draft", "canon"]),
  version: z.number().int().min(1),
  created_at: z.string(),
  updated_at: z.string(),
  canonized_at: z.string().nullable(),
  canon_assurance: assuranceSchema,
}).strict();

export const listSharedEventsInput = z.object({
  canon_status: z.enum(["draft", "canon"]).optional(),
  query: nonBlankText(200).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  offset: z.number().int().min(0).max(10_000).optional(),
}).strict();

export const listEventPerceptionsInput = z.object({
  event_id: z.string().uuid(),
}).strict();

export const createSharedEventInput = z.object({
  factual_core: nonBlankText(10_000),
  occurred_on: dateStringSchema.nullable().optional(),
  location: nonBlankText(500).nullable().optional(),
  participants: z.array(nonBlankText(120)).max(100).optional(),
  grant_personas: z.array(identifier).max(20).optional(),
  required_approvers: z.array(identifier).min(1).max(20).optional(),
}).strict();

export const updateSharedEventInput = z.object({
  event_id: z.string().uuid(),
  expected_version: z.number().int().min(1),
  factual_core: nonBlankText(10_000).optional(),
  occurred_on: dateStringSchema.nullable().optional(),
  location: nonBlankText(500).nullable().optional(),
  participants: z.array(nonBlankText(120)).max(100).optional(),
  required_approvers: z.array(identifier).min(1).max(20).optional(),
  confirm_reopen_canon: z.boolean().optional(),
}).strict().refine(
  (v) =>
    v.factual_core !== undefined ||
    v.occurred_on !== undefined ||
    v.location !== undefined ||
    v.participants !== undefined ||
    v.required_approvers !== undefined,
  "Minimal satu perubahan harus diberikan.",
);

export const shareSharedEventInput = z.object({
  event_id: z.string().uuid(),
  grantee_persona_id: identifier,
}).strict();

export const upsertMyPerceptionInput = z.object({
  event_id: z.string().uuid(),
  interpretation: nonBlankText(10_000),
  expected_version: z.number().int().min(1).optional(),
  confirm_reopen_canon: z.boolean().optional(),
}).strict();

export const shareMyPerceptionInput = z.object({
  perception_id: z.string().uuid(),
  grantee_persona_id: identifier,
}).strict();

export const approveSharedEventInput = z.object({
  event_id: z.string().uuid(),
  expected_version: z.number().int().min(1),
  note: nonBlankText(1000).optional(),
}).strict();

export const canonizeSharedEventInput = z.object({
  event_id: z.string().uuid(),
  expected_version: z.number().int().min(1),
  confirmation: z.literal("JADIKAN CANON"),
  note: nonBlankText(1000).optional(),
}).strict();

export const canonizeMyPerceptionInput = z.object({
  perception_id: z.string().uuid(),
  expected_version: z.number().int().min(1),
  confirmation: z.literal("JADIKAN CANON"),
  note: nonBlankText(1000).optional(),
}).strict();

type RpcClient = Pick<SupabaseContext["supabase"], "rpc">;
type ToolResult = {
  isError?: boolean;
  content: { type: "text"; text: string }[];
};

const denied = (): ToolResult => ({
  isError: true,
  content: [{ type: "text", text: "Data tidak tersedia atau akses ditolak." }],
});

const errText = (text: string): ToolResult => ({
  isError: true,
  content: [{ type: "text", text }],
});

const output = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
});

function verifyClaims(
  verifiedClaims: SupabaseContext["jwtClaims"],
): z.output<typeof verifiedClaimsSchema> | null {
  const parsed = verifiedClaimsSchema.safeParse(verifiedClaims);
  if (!parsed.success || parsed.data.exp <= Date.now() / 1000) {
    return null;
  }
  return parsed.data;
}

function callerMatchesClaims(
  caller: z.output<typeof callerSchema>,
  claims: z.output<typeof verifiedClaimsSchema>,
): boolean {
  return (
    caller.subject_id === claims.sub &&
    caller.issuer === claims.iss &&
    caller.client_id === claims.client_id
  );
}

export function personaWriteAdapter(
  supabase: RpcClient,
  verifiedClaims: SupabaseContext["jwtClaims"],
) {
  async function callRpc(
    rpc: string,
    params: Record<string, unknown>,
  ): Promise<
    { claims: z.output<typeof verifiedClaimsSchema>; data: unknown } | null
  > {
    const claims = verifyClaims(verifiedClaims);
    if (!claims) return null;
    const { data, error } = await supabase.rpc(rpc, params);
    if (error || !data) return null;
    return { claims, data };
  }

  return {
    listEvents: async (input: unknown): Promise<ToolResult> => {
      try {
        const args = listSharedEventsInput.parse(input);
        const res = await callRpc("runtime_list_shared_events", {
          p_canon_status: args.canon_status ?? null,
          p_query: args.query ?? null,
          p_limit: args.limit ?? 20,
          p_offset: args.offset ?? 0,
        });
        if (!res) return denied();
        const envelope = z.object({
          caller: callerSchema,
          total: z.number().int().min(0),
          events: z.array(sharedEventStep8Schema),
        }).strict().parse(res.data);
        if (!callerMatchesClaims(envelope.caller, res.claims)) return denied();
        for (const ev of envelope.events) {
          if (ev.reader_persona_id !== envelope.caller.persona_id) {
            return denied();
          }
        }
        return output({ kind: "shared_event_list", ...envelope });
      } catch {
        return denied();
      }
    },

    listEventPerceptions: async (input: unknown): Promise<ToolResult> => {
      try {
        const args = listEventPerceptionsInput.parse(input);
        const res = await callRpc("runtime_list_event_perceptions", {
          p_event_id: args.event_id,
        });
        if (!res) return denied();
        const envelope = z.object({
          caller: callerSchema,
          event_id: z.string().uuid(),
          perceptions: z.array(perceptionStep8Schema),
        }).strict().parse(res.data);
        if (
          !callerMatchesClaims(envelope.caller, res.claims) ||
          envelope.event_id !== args.event_id
        ) return denied();
        for (const p of envelope.perceptions) {
          if (
            p.shared_event_id !== args.event_id ||
            p.reader_persona_id !== envelope.caller.persona_id ||
            (p.access_basis === "owner") !==
              (p.owner_persona_id === p.reader_persona_id)
          ) return denied();
        }
        return output({ kind: "event_perception_list", ...envelope });
      } catch {
        return denied();
      }
    },

    createEvent: async (input: unknown): Promise<ToolResult> => {
      try {
        const args = createSharedEventInput.parse(input);
        const res = await callRpc("runtime_create_shared_event", {
          p_factual_core: args.factual_core,
          p_occurred_on: args.occurred_on ?? null,
          p_location: args.location ?? null,
          p_participants: args.participants ?? [],
          p_grant_personas: args.grant_personas ?? [],
          p_required_approvers: args.required_approvers ?? [],
        });
        if (!res) return denied();
        const envelope = z.object({
          status: z.literal("ok"),
          caller: callerSchema,
          event: sharedEventStep8Schema,
        }).strict().parse(res.data);
        if (
          !callerMatchesClaims(envelope.caller, res.claims) ||
          envelope.event.reader_persona_id !== envelope.caller.persona_id ||
          envelope.event.canon_status !== "draft"
        ) return denied();
        return output({
          kind: "shared_event_created",
          caller: envelope.caller,
          event: envelope.event,
        });
      } catch {
        return denied();
      }
    },

    updateEvent: async (input: unknown): Promise<ToolResult> => {
      try {
        const args = updateSharedEventInput.parse(input);
        const res = await callRpc("runtime_update_shared_event", {
          p_event_id: args.event_id,
          p_expected_version: args.expected_version,
          p_factual_core: args.factual_core ?? null,
          p_occurred_on: args.occurred_on ?? null,
          p_clear_occurred_on: args.occurred_on === null,
          p_location: args.location ?? null,
          p_clear_location: args.location === null,
          p_participants: args.participants ?? null,
          p_required_approvers: args.required_approvers ?? null,
          p_confirm_reopen_canon: args.confirm_reopen_canon ?? false,
        });
        if (!res) return denied();
        const parsed = z.discriminatedUnion("status", [
          z.object({
            status: z.literal("ok"),
            caller: callerSchema,
            event: sharedEventStep8Schema,
          }).strict(),
          z.object({
            status: z.literal("version_conflict"),
            caller: callerSchema,
            current_version: z.number().int().min(1),
          }).strict(),
          z.object({
            status: z.literal("canon_reopen_required"),
            caller: callerSchema,
            current_version: z.number().int().min(1),
          }).strict(),
          z.object({
            status: z.literal("required_approver_removal_denied"),
            caller: callerSchema,
            blocked_personas: z.array(identifier),
          }).strict(),
        ]).parse(res.data);
        if (!callerMatchesClaims(parsed.caller, res.claims)) return denied();
        if (parsed.status === "version_conflict") {
          return errText(
            `Versi event berubah (versi saat ini: ${parsed.current_version}). Baca ulang event sebelum mengedit.`,
          );
        }
        if (parsed.status === "canon_reopen_required") {
          return errText(
            "Event sudah berstatus canon. Sertakan confirm_reopen_canon: true untuk mengoreksinya kembali menjadi draft.",
          );
        }
        if (parsed.status === "required_approver_removal_denied") {
          return errText(
            `Tidak dapat mencoret required_approvers lain secara sepihak: ${
              parsed.blocked_personas.join(", ")
            }.`,
          );
        }
        if (
          parsed.event.event_id !== args.event_id ||
          parsed.event.reader_persona_id !== parsed.caller.persona_id
        ) return denied();
        return output({
          kind: "shared_event_updated",
          caller: parsed.caller,
          event: parsed.event,
        });
      } catch {
        return denied();
      }
    },

    setEventShare: async (
      input: unknown,
      grant: boolean,
    ): Promise<ToolResult> => {
      try {
        const args = shareSharedEventInput.parse(input);
        const res = await callRpc("runtime_set_shared_event_grant", {
          p_event_id: args.event_id,
          p_grantee_persona_id: args.grantee_persona_id,
          p_grant: grant,
        });
        if (!res) return denied();
        const parsed = z.discriminatedUnion("status", [
          z.object({
            status: z.literal("ok"),
            caller: callerSchema,
            event_id: z.string().uuid(),
            grantee_persona_id: identifier,
            granted: z.boolean(),
          }).strict(),
          z.object({
            status: z.literal("required_approver_locked"),
            caller: callerSchema,
          }).strict(),
        ]).parse(res.data);
        if (!callerMatchesClaims(parsed.caller, res.claims)) return denied();
        if (parsed.status === "required_approver_locked") {
          return errText(
            "Tidak dapat mencabut hak baca persona yang masih terdaftar di required_approvers.",
          );
        }
        return output({
          kind: "shared_event_grant_updated",
          caller: parsed.caller,
          event_id: parsed.event_id,
          grantee_persona_id: parsed.grantee_persona_id,
          granted: parsed.granted,
        });
      } catch {
        return denied();
      }
    },

    upsertMyPerception: async (input: unknown): Promise<ToolResult> => {
      try {
        const args = upsertMyPerceptionInput.parse(input);
        const res = await callRpc("runtime_upsert_my_perception", {
          p_event_id: args.event_id,
          p_interpretation: args.interpretation,
          p_expected_version: args.expected_version ?? null,
          p_confirm_reopen_canon: args.confirm_reopen_canon ?? false,
        });
        if (!res) return denied();
        const parsed = z.discriminatedUnion("status", [
          z.object({
            status: z.literal("ok"),
            caller: callerSchema,
            perception: perceptionStep8Schema,
          }).strict(),
          z.object({
            status: z.literal("version_conflict"),
            caller: callerSchema,
            current_version: z.number().int().min(0),
          }).strict(),
          z.object({
            status: z.literal("canon_reopen_required"),
            caller: callerSchema,
            current_version: z.number().int().min(1),
          }).strict(),
          z.object({
            status: z.literal("required_approver_removal_denied"),
            caller: callerSchema,
            blocked_personas: z.array(identifier),
          }).strict(),
        ]).parse(res.data);
        if (!callerMatchesClaims(parsed.caller, res.claims)) return denied();
        if (parsed.status === "version_conflict") {
          return errText(
            `Versi perception tidak cocok (versi saat ini: ${parsed.current_version}). Baca ulang sebelum mengubah.`,
          );
        }
        if (parsed.status === "canon_reopen_required") {
          return errText(
            "Perception sudah berstatus canon. Sertakan confirm_reopen_canon: true untuk mengoreksinya kembali menjadi draft.",
          );
        }
        if (
          parsed.perception.shared_event_id !== args.event_id ||
          parsed.perception.owner_persona_id !== parsed.caller.persona_id ||
          parsed.perception.reader_persona_id !== parsed.caller.persona_id
        ) return denied();
        return output({
          kind: "my_perception_saved",
          caller: parsed.caller,
          perception: parsed.perception,
        });
      } catch {
        return denied();
      }
    },

    setMyPerceptionShare: async (
      input: unknown,
      grant: boolean,
    ): Promise<ToolResult> => {
      try {
        const args = shareMyPerceptionInput.parse(input);
        const res = await callRpc("runtime_set_my_perception_grant", {
          p_perception_id: args.perception_id,
          p_grantee_persona_id: args.grantee_persona_id,
          p_grant: grant,
        });
        if (!res) return denied();
        const parsed = z.object({
          status: z.literal("ok"),
          caller: callerSchema,
          perception_id: z.string().uuid(),
          grantee_persona_id: identifier,
          granted: z.boolean(),
        }).strict().parse(res.data);
        if (!callerMatchesClaims(parsed.caller, res.claims)) return denied();
        return output({
          kind: "my_perception_grant_updated",
          caller: parsed.caller,
          perception_id: parsed.perception_id,
          grantee_persona_id: parsed.grantee_persona_id,
          granted: parsed.granted,
        });
      } catch {
        return denied();
      }
    },

    approveEvent: async (input: unknown): Promise<ToolResult> => {
      try {
        const args = approveSharedEventInput.parse(input);
        const res = await callRpc("runtime_approve_shared_event", {
          p_event_id: args.event_id,
          p_expected_version: args.expected_version,
          p_note: args.note ?? null,
        });
        if (!res) return denied();
        const parsed = z.discriminatedUnion("status", [
          z.object({
            status: z.literal("ok"),
            caller: callerSchema,
            event: sharedEventStep8Schema,
            consensus: z.object({
              required_approvers: z.array(identifier),
              approved_by: z.array(identifier),
              pending_approvers: z.array(identifier),
              ready_for_canon: z.boolean(),
            }).strict(),
          }).strict(),
          z.object({
            status: z.literal("version_conflict"),
            caller: callerSchema,
            current_version: z.number().int().min(1),
          }).strict(),
          z.object({
            status: z.literal("already_canon"),
            caller: callerSchema,
            event: sharedEventStep8Schema,
          }).strict(),
        ]).parse(res.data);
        if (!callerMatchesClaims(parsed.caller, res.claims)) return denied();
        if (parsed.status === "version_conflict") {
          return errText(
            `Versi event berubah (versi saat ini: ${parsed.current_version}). Baca ulang sebelum menyetujui.`,
          );
        }
        if (parsed.status === "already_canon") {
          return output({
            kind: "shared_event_already_canon",
            caller: parsed.caller,
            event: parsed.event,
          });
        }
        return output({
          kind: "shared_event_approved",
          caller: parsed.caller,
          event: parsed.event,
          consensus: parsed.consensus,
        });
      } catch {
        return denied();
      }
    },

    canonizeEvent: async (input: unknown): Promise<ToolResult> => {
      try {
        const args = canonizeSharedEventInput.parse(input);
        const res = await callRpc("runtime_canonize_shared_event", {
          p_event_id: args.event_id,
          p_expected_version: args.expected_version,
          p_confirmation: args.confirmation,
          p_note: args.note ?? null,
        });
        if (!res) return denied();
        const parsed = z.discriminatedUnion("status", [
          z.object({
            status: z.literal("ok"),
            caller: callerSchema,
            event: sharedEventStep8Schema,
          }).strict(),
          z.object({
            status: z.literal("already_canon"),
            caller: callerSchema,
            event: sharedEventStep8Schema,
          }).strict(),
          z.object({
            status: z.literal("version_conflict"),
            caller: callerSchema,
            current_version: z.number().int().min(1),
          }).strict(),
          z.object({
            status: z.literal("consensus_pending"),
            caller: callerSchema,
            current_version: z.number().int().min(1),
            required_approvers: z.array(identifier),
            approved_by: z.array(identifier),
            pending_approvers: z.array(identifier),
          }).strict(),
        ]).parse(res.data);
        if (!callerMatchesClaims(parsed.caller, res.claims)) return denied();
        if (parsed.status === "version_conflict") {
          return errText(
            `Versi event berubah (versi saat ini: ${parsed.current_version}). Baca ulang sebelum canonization.`,
          );
        }
        if (parsed.status === "consensus_pending") {
          return errText(
            `Konsensus belum lengkap untuk versi ${parsed.current_version}. Menunggu persetujuan: ${
              parsed.pending_approvers.join(", ") ||
              "tidak ada required_approvers"
            }.`,
          );
        }
        return output({
          kind: parsed.status === "already_canon"
            ? "shared_event_already_canon"
            : "shared_event_canonized",
          caller: parsed.caller,
          event: parsed.event,
        });
      } catch {
        return denied();
      }
    },

    canonizeMyPerception: async (input: unknown): Promise<ToolResult> => {
      try {
        const args = canonizeMyPerceptionInput.parse(input);
        const res = await callRpc("runtime_canonize_my_perception", {
          p_perception_id: args.perception_id,
          p_expected_version: args.expected_version,
          p_confirmation: args.confirmation,
          p_note: args.note ?? null,
        });
        if (!res) return denied();
        const parsed = z.discriminatedUnion("status", [
          z.object({
            status: z.literal("ok"),
            caller: callerSchema,
            perception: perceptionStep8Schema,
          }).strict(),
          z.object({
            status: z.literal("already_canon"),
            caller: callerSchema,
            perception: perceptionStep8Schema,
          }).strict(),
          z.object({
            status: z.literal("version_conflict"),
            caller: callerSchema,
            current_version: z.number().int().min(1),
          }).strict(),
        ]).parse(res.data);
        if (!callerMatchesClaims(parsed.caller, res.claims)) return denied();
        if (parsed.status === "version_conflict") {
          return errText(
            `Versi perception berubah (versi saat ini: ${parsed.current_version}). Baca ulang sebelum canonization.`,
          );
        }
        return output({
          kind: parsed.status === "already_canon"
            ? "my_perception_already_canon"
            : "my_perception_canonized",
          caller: parsed.caller,
          perception: parsed.perception,
        });
      } catch {
        return denied();
      }
    },
  };
}
