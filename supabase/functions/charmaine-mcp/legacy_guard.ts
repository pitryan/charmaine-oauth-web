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

const callerSchema = z.object({
  subject_id: z.string().uuid(),
  issuer: z.string(),
  client_id: z.string(),
  surface_id: identifier,
  persona_id: identifier,
  access_scope: z.literal("multi_persona:read"),
}).strict();

export type LegacyGuardClient = Pick<SupabaseContext["supabase"], "rpc">;

export type LegacyToolResult = {
  isError?: boolean;
  content: { type: "text"; text: string }[];
};

const denied = (): LegacyToolResult => ({
  isError: true,
  content: [{ type: "text", text: "Data tidak tersedia atau akses ditolak." }],
});

/**
 * Default-deny MCP boundary for transitional legacy charmaine_memories tools.
 * Only gateway-verified OAuth sessions explicitly bound to persona_id = "syzeline"
 * may invoke legacy handlers. Foreign, unbound, revoked, or non-Syzeline persona
 * bindings are rejected before touching legacy queries or RPCs.
 */
export async function guardSyzelineLegacyTool(
  supabase: LegacyGuardClient,
  verifiedClaims: SupabaseContext["jwtClaims"],
  run: () => Promise<LegacyToolResult> | LegacyToolResult,
): Promise<LegacyToolResult> {
  try {
    const claims = verifiedClaimsSchema.safeParse(verifiedClaims);
    if (!claims.success || claims.data.exp <= Date.now() / 1000) {
      return denied();
    }
    const { data, error } = await supabase.rpc("runtime_persona_caller", {});
    if (error || !data) return denied();
    const parsed = z.array(callerSchema).length(1).safeParse(data);
    if (!parsed.success) return denied();
    const caller = parsed.data[0];
    if (
      caller.subject_id !== claims.data.sub ||
      caller.issuer !== claims.data.iss ||
      caller.client_id !== claims.data.client_id ||
      caller.persona_id !== "syzeline"
    ) {
      return denied();
    }
    return await run();
  } catch {
    return denied();
  }
}
