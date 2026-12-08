import type { McpServer } from "@modelcontextprotocol/server";
import type { SupabaseContext } from "@supabase/server";
import {
  personaContextInput,
  personaPerceptionInput,
  personaReadAdapter,
  sharedEventInput,
} from "./persona_reads.ts";
import {
  approveSharedEventInput,
  canonizeMyPerceptionInput,
  canonizeSharedEventInput,
  createSharedEventInput,
  listEventPerceptionsInput,
  listSharedEventsInput,
  personaWriteAdapter,
  shareMyPerceptionInput,
  shareSharedEventInput,
  updateSharedEventInput,
  upsertMyPerceptionInput,
} from "./persona_writes.ts";
import {
  correctMyMemoryInput,
  createMyMemoryInput,
  deleteMyMemoryInput,
  listMyMemoriesInput,
  personaMemoryAdapter,
  promoteMyMemoryInput,
  searchMyMemoriesInput,
} from "./persona_memories.ts";

export function registerPersonaReadTools(
  server: McpServer,
  context: Pick<SupabaseContext, "supabase" | "jwtClaims">,
) {
  const adapter = personaReadAdapter(context.supabase, context.jwtClaims);
  const writes = personaWriteAdapter(context.supabase, context.jwtClaims);
  const personalMemories = personaMemoryAdapter(
    context.supabase,
    context.jwtClaims,
  );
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
  server.registerTool("list_shared_events", {
    description:
      "Cari atau daftar shared event yang diizinkan untuk akun dan persona caller (draft maupun canon).",
    inputSchema: listSharedEventsInput,
    annotations: { readOnlyHint: true },
  }, writes.listEvents);
  server.registerTool("list_event_perceptions", {
    description:
      "Daftar perception pada satu shared event yang boleh dibaca caller (milik sendiri dan yang dibagikan secara eksplisit).",
    inputSchema: listEventPerceptionsInput,
    annotations: { readOnlyHint: true },
  }, writes.listEventPerceptions);
  server.registerTool("create_shared_event", {
    description:
      "Buat shared event baru berstatus draft. Tentukan grant_personas untuk hak baca dan required_approvers untuk konsensus canon.",
    inputSchema: createSharedEventInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    },
  }, writes.createEvent);
  server.registerTool("update_shared_event", {
    description:
      "Perbarui draft shared event (atau koreksi canon dengan confirm_reopen_canon: true) menggunakan expected_version. Mengubah isi atau required_approvers menggugurkan persetujuan sebelumnya.",
    inputSchema: updateSharedEventInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    },
  }, writes.updateEvent);
  server.registerTool("share_shared_event", {
    description:
      "Berikan hak baca shared event kepada persona lain tanpa mengubah required_approvers.",
    inputSchema: shareSharedEventInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  }, (input) => writes.setEventShare(input, true));
  server.registerTool("revoke_shared_event_share", {
    description:
      "Cabut hak baca shared event dari persona yang tidak berada di required_approvers.",
    inputSchema: shareSharedEventInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  }, (input) => writes.setEventShare(input, false));
  server.registerTool("upsert_my_perception", {
    description:
      "Buat atau perbarui perception milik persona caller sendiri pada shared event yang dapat diakses. Tidak dapat mengubah perception persona lain.",
    inputSchema: upsertMyPerceptionInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    },
  }, writes.upsertMyPerception);
  server.registerTool("share_my_perception", {
    description:
      "Bagikan perception milik caller sendiri secara eksplisit kepada persona lain tanpa memindahkan kepemilikan.",
    inputSchema: shareMyPerceptionInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  }, (input) => writes.setMyPerceptionShare(input, true));
  server.registerTool("revoke_my_perception_share", {
    description:
      "Cabut hak baca perception milik caller sendiri dari persona lain.",
    inputSchema: shareMyPerceptionInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  }, (input) => writes.setMyPerceptionShare(input, false));
  server.registerTool("approve_shared_event", {
    description:
      "Catat persetujuan persona caller sendiri terhadap versi draft shared event saat ini untuk konsensus canon.",
    inputSchema: approveSharedEventInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  }, writes.approveEvent);
  server.registerTool("canonize_shared_event", {
    description:
      "Jadikan shared event berstatus canon setelah seluruh required_approvers menyetujui versi yang sama dan Pitryan memberi konfirmasi eksplisit JADIKAN CANON.",
    inputSchema: canonizeSharedEventInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  }, writes.canonizeEvent);
  server.registerTool("canonize_my_perception", {
    description:
      "Jadikan perception milik persona caller sendiri berstatus canon setelah konfirmasi eksplisit JADIKAN CANON dari Pitryan, secara independen dari event maupun persona lain.",
    inputSchema: canonizeMyPerceptionInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  }, writes.canonizeMyPerception);
  server.registerTool("search_my_memories", {
    description:
      "Cari ingatan autobiografis pribadi milik persona caller sendiri berdasarkan judul atau isi cerita (terisolasi per akun dan persona).",
    inputSchema: searchMyMemoriesInput,
    annotations: { readOnlyHint: true },
  }, personalMemories.searchMyMemories);
  server.registerTool("list_my_memories", {
    description:
      "Daftar ingatan autobiografis pribadi milik persona caller sendiri berdasarkan status, periode, tahun kejadian, tahun ajaran, kategori, jenis memori, atau tautan shared_event_id.",
    inputSchema: listMyMemoriesInput,
    annotations: { readOnlyHint: true },
  }, personalMemories.listMyMemories);
  server.registerTool("create_my_memory", {
    description:
      "Simpan ingatan autobiografis pribadi baru milik persona caller sendiri sebagai draft (Memory Contract v2: event, fact, atau state; opsional ditautkan ke shared_event_id tanpa membuka akses ke persona lain).",
    inputSchema: createMyMemoryInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  }, personalMemories.createMyMemory);
  server.registerTool("promote_my_memory", {
    description:
      "Jadikan ingatan pribadi draft milik persona caller sendiri berstatus canon setelah konfirmasi eksplisit JADIKAN CANON.",
    inputSchema: promoteMyMemoryInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  }, personalMemories.promoteMyMemory);
  server.registerTool("correct_my_memory", {
    description:
      "Koreksi ingatan pribadi milik persona caller sendiri dengan konfirmasi KOREKSI MEMORI; memori hasil koreksi kembali berstatus draft untuk ditinjau ulang.",
    inputSchema: correctMyMemoryInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
    },
  }, personalMemories.correctMyMemory);
  server.registerTool("delete_my_memory", {
    description:
      "Hapus satu ingatan pribadi milik persona caller sendiri secara permanen setelah konfirmasi eksplisit HAPUS PERMANEN.",
    inputSchema: deleteMyMemoryInput,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
    },
  }, personalMemories.deleteMyMemory);
}
