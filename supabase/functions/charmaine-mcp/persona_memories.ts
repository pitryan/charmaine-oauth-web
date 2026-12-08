import { z } from "zod";
import type { SupabaseContext } from "@supabase/server";
import { normalizeCategory } from "./categories.ts";
import { presentMemory } from "./memory_output.ts";
import {
  addTemporalConsistencyIssues,
  continuityModeSchema,
  factualCoreSchema,
  occurredOnSchema,
  semanticMemoryFields,
  temporalNoteSchema,
  temporalPrecisionValueSchema,
  uncertainFieldsValueSchema,
} from "./memory_semantics.ts";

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

const callerSchema = z.object({
  subject_id: z.string().uuid(),
  issuer: z.string(),
  client_id: z.string(),
  surface_id: identifier,
  persona_id: identifier,
  access_scope: z.literal("multi_persona:read"),
}).strict();

const shortText = z.string().trim().min(1).max(120);
const optionalText = (maximum: number) =>
  z.string().trim().min(1).max(maximum).nullable().optional();
const nullableText = (maximum: number) =>
  z.string().trim().min(1).max(maximum).nullable();

const RESERVED_DETAIL_KEYS = new Set([
  "memory_type",
  "expected_at",
  "occurred_at",
  "idempotency_key",
  "request_hash",
  "canonization",
  "corrected_at",
  "correction",
  "corrections",
  "correction_history",
  "last_correction",
  "factual_core",
  "continuity_mode",
  "temporal_precision",
  "uncertain_fields",
  "occurred_on",
  "temporal_note",
]);

const memoryDetails = z.record(z.string(), z.unknown()).refine(
  (value) => JSON.stringify(value).length <= 10_000,
  "Details terlalu besar.",
).refine(
  (value) => Object.keys(value).every((key) => !RESERVED_DETAIL_KEYS.has(key)),
  "Details memakai nama metadata internal.",
);

const detailsPatchSchema = z.record(z.string(), z.unknown()).refine(
  (value) => Object.keys(value).length > 0,
  "Details patch tidak boleh kosong.",
).refine(
  (value) => JSON.stringify(value).length <= 10_000,
  "Details patch terlalu besar.",
).refine(
  (value) => Object.keys(value).every((key) => !RESERVED_DETAIL_KEYS.has(key)),
  "Details patch memakai nama metadata internal.",
);

export const searchMyMemoriesInput = z.object({
  query: z.string().trim().min(2).max(100),
  canon_status: z.enum(["draft", "canon"]).optional(),
  memory_type: z.enum(["event", "fact", "plan", "state"]).optional(),
  shared_event_id: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(10).default(5),
}).strict();

export const listMyMemoriesInput = z.object({
  school_year: z.string().trim().min(1).max(40).optional(),
  period: z.string().trim().min(1).max(160).optional(),
  event_year: z.number().int().min(1).max(9999).optional(),
  category: z.string().trim().min(1).max(120).optional(),
  canon_status: z.enum(["draft", "canon"]).optional(),
  memory_type: z.enum(["event", "fact", "plan", "state"]).optional(),
  shared_event_id: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(20).default(10),
  offset: z.number().int().min(0).default(0),
}).strict();

export const createMyMemoryInput = z.object({
  idempotency_key: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  memory_text: z.string().trim().min(1).max(20_000),
  period: optionalText(160),
  school_year: optionalText(40),
  event_year: z.number().int().min(1).max(9999).nullable().optional(),
  category: shortText.default("slice_of_life"),
  people: z.array(shortText).max(50).default([]),
  tags: z.array(shortText).max(50).default([]),
  emotion: optionalText(120),
  clarity: shortText.default("clear"),
  origin: shortText.default("original_fiction"),
  importance: z.number().int().min(1).max(5).default(3),
  memory_type: z.enum(["event", "fact", "state"]).default("event"),
  occurred_at: z.string().datetime({ offset: true }).nullable().optional(),
  shared_event_id: z.string().uuid().nullable().optional(),
  ...semanticMemoryFields,
  details: memoryDetails.default({}),
}).strict().superRefine(addTemporalConsistencyIssues);

const TEMPORAL_CHANGE_KEYS = [
  "occurred_at",
  "occurred_on",
  "event_year",
  "period",
  "school_year",
  "temporal_note",
  "temporal_precision",
] as const;

const myMemoryCorrectionChangesSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  memory_text: z.string().trim().min(1).max(20_000).optional(),
  period: nullableText(160).optional(),
  school_year: nullableText(40).optional(),
  event_year: z.number().int().min(1).max(9999).nullable().optional(),
  category: shortText.optional(),
  people: z.array(shortText).max(50).optional(),
  tags: z.array(shortText).max(50).optional(),
  emotion: nullableText(120).optional(),
  clarity: shortText.optional(),
  importance: z.number().int().min(1).max(5).optional(),
  memory_type: z.enum(["event", "fact", "state"]).optional(),
  occurred_at: z.string().trim().datetime({ offset: true }).nullable()
    .optional(),
  occurred_on: occurredOnSchema,
  factual_core: factualCoreSchema.optional(),
  continuity_mode: continuityModeSchema.optional(),
  temporal_precision: temporalPrecisionValueSchema.optional(),
  uncertain_fields: uncertainFieldsValueSchema.optional(),
  temporal_note: temporalNoteSchema,
  shared_event_id: z.string().uuid().nullable().optional(),
  details_patch: detailsPatchSchema.optional(),
}).strict().superRefine((value, ctx) => {
  const hasTemporalChange = TEMPORAL_CHANGE_KEYS.some((key) =>
    value[key] !== undefined
  );
  if (!hasTemporalChange) return;
  if (value.temporal_precision === undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["temporal_precision"],
      message: "Koreksi waktu harus menyertakan temporal_precision.",
    });
    return;
  }
  addTemporalConsistencyIssues(value, ctx);
}).refine(
  (value) => Object.values(value).some((entry) => entry !== undefined),
  "Minimal satu perubahan wajib diberikan.",
);

export const correctMyMemoryInput = z.object({
  memory_key: z.string().trim().min(1).max(160),
  expected_title: z.string().trim().min(1).max(200),
  confirmation: z.literal("KOREKSI MEMORI"),
  changes: myMemoryCorrectionChangesSchema,
}).strict();

export const promoteMyMemoryInput = z.object({
  memory_key: z.string().trim().min(1).max(160),
  expected_title: z.string().trim().min(1).max(200),
  confirmation: z.literal("JADIKAN CANON"),
  note: z.string().trim().min(1).max(1000).optional(),
}).strict();

export const deleteMyMemoryInput = z.object({
  memory_key: z.string().trim().min(1).max(160),
  expected_title: z.string().trim().min(1).max(200),
  confirmation: z.literal("HAPUS PERMANEN"),
}).strict();

type RpcClient = Pick<SupabaseContext["supabase"], "rpc">;
type ToolResult = {
  isError?: boolean;
  content: { type: "text"; text: string }[];
};

const MAX_STORED_DETAILS_JSON = 18_000;

const denied = (
  message = "Data tidak tersedia atau akses ditolak.",
): ToolResult => ({
  isError: true,
  content: [{ type: "text", text: message }],
});

const output = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
});

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    return `{${
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => `${JSON.stringify(key)}:${stableJson(child)}`)
        .join(",")
    }}`;
  }
  return JSON.stringify(value) ?? "null";
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(
    new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

function rpcChanges(
  changes: z.output<typeof myMemoryCorrectionChangesSchema>,
) {
  const {
    factual_core,
    continuity_mode,
    temporal_precision,
    uncertain_fields,
    occurred_on,
    temporal_note,
    details_patch,
    ...columns
  } = changes;
  const semanticPatch: Record<string, unknown> = {};

  if (factual_core !== undefined) semanticPatch.factual_core = factual_core;
  if (continuity_mode !== undefined) {
    semanticPatch.continuity_mode = continuity_mode;
  }
  if (uncertain_fields !== undefined) {
    semanticPatch.uncertain_fields = uncertain_fields;
  }

  const hasTemporalChange = TEMPORAL_CHANGE_KEYS.some((key) =>
    changes[key] !== undefined
  );
  if (hasTemporalChange) {
    columns.occurred_at = changes.occurred_at ?? null;
    columns.event_year = changes.event_year ?? null;
    columns.period = changes.period ?? null;
    columns.school_year = changes.school_year ?? null;
    semanticPatch.temporal_precision = temporal_precision;
    semanticPatch.occurred_on = occurred_on ?? null;
    semanticPatch.temporal_note = temporal_note ?? null;
  }

  const mergedDetails = { ...details_patch, ...semanticPatch };
  return {
    ...columns,
    ...(columns.category === undefined
      ? {}
      : { category: normalizeCategory(columns.category) }),
    ...(Object.keys(mergedDetails).length === 0
      ? {}
      : { details_patch: mergedDetails }),
  };
}

export function personaMemoryAdapter(
  supabase: RpcClient,
  verifiedClaims: SupabaseContext["jwtClaims"],
) {
  function checkClaims() {
    const claims = verifiedClaimsSchema.safeParse(verifiedClaims);
    if (!claims.success || claims.data.exp <= Date.now() / 1000) {
      return null;
    }
    return claims.data;
  }

  function verifyCaller(
    rawCaller: unknown,
    claims: z.output<typeof verifiedClaimsSchema>,
  ) {
    const parsed = callerSchema.safeParse(rawCaller);
    if (!parsed.success) return null;
    const caller = parsed.data;
    if (
      caller.subject_id !== claims.sub ||
      caller.issuer !== claims.iss ||
      caller.client_id !== claims.client_id
    ) {
      return null;
    }
    return caller;
  }

  return {
    async searchMyMemories(rawInput: unknown): Promise<ToolResult> {
      try {
        const claims = checkClaims();
        if (!claims) return denied();
        const args = searchMyMemoriesInput.parse(rawInput);
        const { data, error } = await supabase.rpc(
          "runtime_search_my_memories",
          {
            p_query: args.query,
            p_canon_status: args.canon_status ?? null,
            p_memory_type: args.memory_type ?? null,
            p_shared_event_id: args.shared_event_id ?? null,
            p_limit: args.limit,
          },
        );
        if (error || !data || typeof data !== "object") return denied();
        const envelope = data as Record<string, unknown>;
        if (envelope.status !== "ok") return denied();
        const caller = verifyCaller(envelope.caller, claims);
        if (!caller || !Array.isArray(envelope.memories)) return denied();
        const memories = envelope.memories.map((row) => {
          const presented = presentMemory(row);
          if (presented.owner_persona_id !== caller.persona_id) {
            throw new Error("Cross-persona memory leak blocked");
          }
          return presented;
        });
        return output({
          kind: "my_memory_search_results",
          caller,
          count: memories.length,
          memories,
        });
      } catch {
        return denied();
      }
    },

    async listMyMemories(rawInput: unknown): Promise<ToolResult> {
      try {
        const claims = checkClaims();
        if (!claims) return denied();
        const args = listMyMemoriesInput.parse(rawInput);
        const { data, error } = await supabase.rpc("runtime_list_my_memories", {
          p_school_year: args.school_year ?? null,
          p_period: args.period ?? null,
          p_event_year: args.event_year ?? null,
          p_category: args.category ? normalizeCategory(args.category) : null,
          p_canon_status: args.canon_status ?? null,
          p_memory_type: args.memory_type ?? null,
          p_shared_event_id: args.shared_event_id ?? null,
          p_limit: args.limit,
          p_offset: args.offset,
        });
        if (error || !data || typeof data !== "object") return denied();
        const envelope = data as Record<string, unknown>;
        if (envelope.status !== "ok") return denied();
        const caller = verifyCaller(envelope.caller, claims);
        if (
          !caller || !Array.isArray(envelope.memories) ||
          typeof envelope.total !== "number"
        ) {
          return denied();
        }
        const memories = envelope.memories.map((row) => {
          const presented = presentMemory(row);
          if (presented.owner_persona_id !== caller.persona_id) {
            throw new Error("Cross-persona memory leak blocked");
          }
          return presented;
        });
        return output({
          kind: "my_memory_list",
          caller,
          count: memories.length,
          total: envelope.total,
          offset: args.offset,
          memories,
        });
      } catch {
        return denied();
      }
    },

    async createMyMemory(rawInput: unknown): Promise<ToolResult> {
      try {
        const claims = checkClaims();
        if (!claims) return denied();
        const input = createMyMemoryInput.parse(rawInput);
        const normalizedCategory = normalizeCategory(input.category);
        const normalizedInput = { ...input, category: normalizedCategory };
        const { idempotency_key, ...hashable } = normalizedInput;
        const request_hash = await sha256(stableJson(hashable));

        const storedDetails = {
          ...input.details,
          memory_type: input.memory_type,
          occurred_at: input.occurred_at ?? null,
          factual_core: input.factual_core,
          continuity_mode: input.continuity_mode,
          temporal_precision: input.temporal_precision,
          uncertain_fields: input.uncertain_fields,
          ...(input.occurred_on === undefined
            ? {}
            : { occurred_on: input.occurred_on }),
          ...(input.temporal_note === undefined
            ? {}
            : { temporal_note: input.temporal_note }),
          idempotency_key,
          request_hash,
        };

        if (JSON.stringify(storedDetails).length > MAX_STORED_DETAILS_JSON) {
          return denied("Details memori melebihi batas ukuran.");
        }

        const memoryKey = `mem_${crypto.randomUUID()}`;
        const { data, error } = await supabase.rpc("runtime_create_my_memory", {
          p_memory_key: memoryKey,
          p_title: input.title,
          p_memory_text: input.memory_text,
          p_period: input.period ?? null,
          p_school_year: input.school_year ?? null,
          p_event_year: input.event_year ?? null,
          p_category: normalizedCategory,
          p_people: input.people,
          p_tags: input.tags,
          p_emotion: input.emotion ?? null,
          p_clarity: input.clarity,
          p_origin: input.origin,
          p_importance: input.importance,
          p_shared_event_id: input.shared_event_id ?? null,
          p_details: storedDetails,
        });
        if (error || !data || typeof data !== "object") return denied();
        const envelope = data as Record<string, unknown>;
        const caller = verifyCaller(envelope.caller, claims);
        if (!caller) return denied();
        if (envelope.status === "idempotency_conflict") {
          return denied(
            "Idempotency key sudah dipakai untuk memori yang berbeda.",
          );
        }
        if (envelope.status === "shared_event_denied") {
          return denied(
            "Shared event yang ditautkan tidak ditemukan atau akses ditolak.",
          );
        }
        if (envelope.status !== "ok") return denied();
        const memory = z.object({
          memory_key: z.string(),
          owner_persona_id: identifier,
          shared_event_id: z.string().uuid().nullable(),
          title: z.string(),
          canon_status: z.enum(["draft", "canon"]),
          created_at: z.string(),
        }).strict().parse(envelope.memory);
        if (memory.owner_persona_id !== caller.persona_id) return denied();
        return output({
          kind: "my_memory_created",
          caller,
          replayed: Boolean(envelope.replayed),
          memory,
        });
      } catch {
        return denied();
      }
    },

    async promoteMyMemory(rawInput: unknown): Promise<ToolResult> {
      try {
        const claims = checkClaims();
        if (!claims) return denied();
        const args = promoteMyMemoryInput.parse(rawInput);
        const { data, error } = await supabase.rpc(
          "runtime_promote_my_memory",
          {
            p_memory_key: args.memory_key,
            p_expected_title: args.expected_title,
            p_confirmation: args.confirmation,
            p_note: args.note ?? null,
          },
        );
        if (error || !data || typeof data !== "object") {
          return denied(
            "Memori tidak ditemukan atau tidak dapat dipromosikan.",
          );
        }
        const envelope = data as Record<string, unknown>;
        const caller = verifyCaller(envelope.caller, claims);
        if (!caller || envelope.status !== "ok") {
          return denied(
            "Memori tidak ditemukan atau tidak dapat dipromosikan.",
          );
        }
        const memory = z.object({
          memory_key: z.string(),
          owner_persona_id: identifier,
          shared_event_id: z.string().uuid().nullable(),
          title: z.string(),
          canon_status: z.literal("canon"),
        }).strict().parse(envelope.memory);
        if (
          memory.owner_persona_id !== caller.persona_id ||
          memory.memory_key !== args.memory_key ||
          memory.title !== args.expected_title
        ) {
          return denied(
            "Memori tidak ditemukan atau tidak dapat dipromosikan.",
          );
        }
        return output({
          kind: "my_memory_promoted",
          caller,
          promoted: Boolean(envelope.promoted),
          already_canon: Boolean(envelope.already_canon),
          memory,
        });
      } catch {
        return denied("Memori tidak ditemukan atau tidak dapat dipromosikan.");
      }
    },

    async correctMyMemory(rawInput: unknown): Promise<ToolResult> {
      try {
        const claims = checkClaims();
        if (!claims) return denied();
        const args = correctMyMemoryInput.parse(rawInput);
        const { data, error } = await supabase.rpc(
          "runtime_correct_my_memory",
          {
            p_memory_key: args.memory_key,
            p_expected_title: args.expected_title,
            p_confirmation: args.confirmation,
            p_changes: rpcChanges(args.changes),
          },
        );
        if (error || !data || typeof data !== "object") {
          return denied("Memori tidak ditemukan atau tidak dapat dikoreksi.");
        }
        const envelope = data as Record<string, unknown>;
        const caller = verifyCaller(envelope.caller, claims);
        if (!caller) {
          return denied("Memori tidak ditemukan atau tidak dapat dikoreksi.");
        }
        if (envelope.status === "shared_event_denied") {
          return denied(
            "Shared event yang ditautkan tidak ditemukan atau akses ditolak.",
          );
        }
        if (envelope.status !== "ok") {
          return denied("Memori tidak ditemukan atau tidak dapat dikoreksi.");
        }
        const memory = z.object({
          memory_key: z.string(),
          owner_persona_id: identifier,
          shared_event_id: z.string().uuid().nullable(),
          title: z.string(),
          canon_status: z.literal("draft"),
        }).strict().parse(envelope.memory);
        if (
          memory.owner_persona_id !== caller.persona_id ||
          memory.memory_key !== args.memory_key
        ) {
          return denied("Memori tidak ditemukan atau tidak dapat dikoreksi.");
        }
        return output({
          kind: "my_memory_corrected",
          caller,
          memory,
        });
      } catch {
        return denied("Memori tidak ditemukan atau tidak dapat dikoreksi.");
      }
    },

    async deleteMyMemory(rawInput: unknown): Promise<ToolResult> {
      try {
        const claims = checkClaims();
        if (!claims) return denied();
        const args = deleteMyMemoryInput.parse(rawInput);
        const { data, error } = await supabase.rpc(
          "runtime_delete_my_memory",
          {
            p_memory_key: args.memory_key,
            p_expected_title: args.expected_title,
            p_confirmation: args.confirmation,
          },
        );
        if (error || !data || typeof data !== "object") {
          return denied("Gagal menghapus memori secara permanen.");
        }
        const envelope = data as Record<string, unknown>;
        const caller = verifyCaller(envelope.caller, claims);
        if (!caller || envelope.status !== "ok") {
          return denied("Gagal menghapus memori secara permanen.");
        }
        if (!envelope.deleted) {
          return output({
            kind: "my_memory_deleted",
            caller,
            deleted: false,
            already_absent: true,
          });
        }
        const memory = z.object({
          memory_key: z.string(),
          owner_persona_id: identifier,
          title: z.string(),
          canon_status: z.string(),
        }).strict().parse(envelope.memory);
        if (memory.owner_persona_id !== caller.persona_id) {
          return denied("Gagal menghapus memori secara permanen.");
        }
        return output({
          kind: "my_memory_deleted",
          caller,
          deleted: true,
          already_absent: false,
          memory,
        });
      } catch {
        return denied("Gagal menghapus memori secara permanen.");
      }
    },
  };
}
