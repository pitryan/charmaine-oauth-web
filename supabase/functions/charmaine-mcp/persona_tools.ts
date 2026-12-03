import type { McpServer } from "@modelcontextprotocol/server";
import type { SupabaseContext } from "@supabase/server";
import {
  personaContextInput,
  personaPerceptionInput,
  personaReadAdapter,
  sharedEventInput,
} from "./persona_reads.ts";

export function registerPersonaReadTools(
  server: McpServer,
  context: Pick<SupabaseContext, "supabase" | "jwtClaims">,
) {
  const adapter = personaReadAdapter(context.supabase, context.jwtClaims);
  server.registerTool("get_persona_context", {
    description:
      "Baca identitas caller dari autentikasi dan binding yang disetujui. Persona tidak dapat dipilih lewat prompt.",
    inputSchema: personaContextInput,
    annotations: { readOnlyHint: true },
  }, adapter.context);
  server.registerTool("read_shared_event", {
    description:
      "Baca fakta satu event yang diizinkan untuk akun dan persona caller. Membaca event tidak berarti mengalaminya.",
    inputSchema: sharedEventInput,
    annotations: { readOnlyHint: true },
  }, adapter.event);
  server.registerTool("read_persona_perception", {
    description:
      "Baca interpretasi pemilik perception. Perception persona lain memerlukan explicit grant dan akses event. Pertahankan owner_persona_id; jangan menganggapnya pengalaman reader.",
    inputSchema: personaPerceptionInput,
    annotations: { readOnlyHint: true },
  }, adapter.perception);
}
