import { z } from "zod";
import type { SupabaseContext } from "@supabase/server";

// Only index.ts's authenticated middleware context may supply these claims.
// This validates the application contract; it does NOT verify a JWT signature.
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
const eventSchema = z.object({
  event_id: z.string().uuid(),
  factual_core: z.string(),
  occurred_on: z.string().nullable(),
  location: z.string().nullable(),
  participants: z.array(z.string()),
  canon_status: z.enum(["draft", "canon"]),
  created_at: z.string(),
  reader_persona_id: identifier,
}).strict();
const perceptionSchema = z.object({
  perception_id: z.string().uuid(),
  shared_event_id: z.string().uuid(),
  owner_persona_id: identifier,
  reader_persona_id: identifier,
  access_basis: z.enum(["owner", "explicit_grant"]),
  grounding_source: z.literal("shared_event"),
  interpretation: z.string(),
  canon_status: z.enum(["draft", "canon"]),
  created_at: z.string(),
}).strict();
export const personaContextInput = z.object({}).strict();
export const sharedEventInput = z.object({ event_id: z.string().uuid() })
  .strict();
export const personaPerceptionInput = z.object({
  perception_id: z.string().uuid(),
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
const output = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
});

// This closure is request-scoped. No admin client, raw bearer decoding,
// impersonation parameters, cached persona, or fallback to legacy data.
export function personaReadAdapter(
  supabase: RpcClient,
  verifiedClaims: SupabaseContext["jwtClaims"],
) {
  async function read(
    kind: "caller_context" | "shared_event" | "persona_perception",
    input: unknown,
  ): Promise<ToolResult> {
    try {
      const claims = verifiedClaimsSchema.safeParse(verifiedClaims);
      if (!claims.success || claims.data.exp <= Date.now() / 1000) {
        return denied();
      }
      const args = kind === "caller_context"
        ? personaContextInput.parse(input)
        : kind === "shared_event"
        ? sharedEventInput.parse(input)
        : personaPerceptionInput.parse(input);
      const rpc = kind === "caller_context"
        ? "runtime_persona_caller"
        : kind === "shared_event"
        ? "runtime_read_shared_event"
        : "runtime_read_persona_perception";
      const params = "event_id" in args
        ? { p_event_id: args.event_id }
        : "perception_id" in args
        ? { p_perception_id: args.perception_id }
        : {};
      const { data, error } = await supabase.rpc(rpc, params);
      if (error || !data) return denied();
      const envelope = kind === "caller_context"
        ? { caller: z.array(callerSchema).length(1).parse(data)[0] }
        : kind === "shared_event"
        ? z.object({ caller: callerSchema, event: eventSchema }).strict().parse(
          data,
        )
        : z.object({ caller: callerSchema, perception: perceptionSchema })
          .strict().parse(data);
      const caller = envelope.caller;
      if (
        caller.subject_id !== claims.data.sub ||
        caller.issuer !== claims.data.iss ||
        caller.client_id !== claims.data.client_id
      ) return denied();
      if (
        "event" in envelope &&
        (envelope.event.event_id !== (args as { event_id: string }).event_id ||
          envelope.event.reader_persona_id !== caller.persona_id)
      ) return denied();
      if ("perception" in envelope) {
        const p = envelope.perception;
        if (
          p.perception_id !==
            (args as { perception_id: string }).perception_id ||
          p.reader_persona_id !== caller.persona_id ||
          (p.access_basis === "owner") !==
            (p.owner_persona_id === p.reader_persona_id)
        ) return denied();
      }
      return output({ kind, ...envelope });
    } catch {
      return denied();
    }
  }
  return {
    context: (input: unknown) => read("caller_context", input),
    event: (input: unknown) => read("shared_event", input),
    perception: (input: unknown) => read("persona_perception", input),
  };
}
