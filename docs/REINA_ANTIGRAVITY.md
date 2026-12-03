# Step 6.5: Reina Kirana dan mapping Antigravity

Keputusan final pengguna: `chatgpt → syzeline`, `gemini → cryavelle`,
`antigravity → reina`. Reina Kirana adalah persona utama/steward Antigravity.
Syzeline bukan lagi default Antigravity. Identitas tetap terpisah dari surface.

Baseline Step 6: `fc399095dc2bb248f2f549afb97efc8e7b47b599`; baseline Step 7:
`ea70304d1c91b8f9228abc46306f25e37224a583`. Mapping Antigravity ke Syzeline pada
kedua baseline adalah sejarah yang benar pada waktunya, bukan bug atau hasil
audit yang dibatalkan.

## Perubahan terbatas

Migration baru `20261203000000_reina_antigravity.sql`:

1. Mengunci registry dan surface dalam transaksi untuk mencegah race dengan
   penulisan administratif lain.
2. Menolak jika `reina` sudah ada (termasuk metadata identik), Antigravity bukan
   Syzeline, atau mapping ChatGPT/Gemini tidak sesuai baseline yang direview.
   Tidak ada upsert, silent overwrite, atau adopsi identity existing.
3. Memasukkan tepat satu identity: `persona_id = reina`,
   `display_name = Reina Kirana`.
4. Mengubah hanya `persona_surfaces.antigravity.persona_id` menjadi `reina`.

Tidak ada perubahan schema, RPC, privilege, RLS, atau runtime handler. Identity
Syzeline/Cryavelle beserta metadata tetap sama. Row `persona_client_bindings`
tidak diedit: client tetap menunjuk surface yang sama, lalu resolver existing
menghasilkan persona baru. Semua binding Antigravity existing mengikuti mapping
Reina pada request berikutnya; token lama tidak memilih persona sebelumnya. Ini
perubahan konfigurasi routing yang disengaja, bukan registrasi client baru.

Tidak ada perubahan pada legacy `charmaine_memories`, perspective `charmaine`,
shared events, perceptions, atau grants. Tidak ada memory/perception Reina yang
dibuat. Status canon keputusan identity tidak mempromosikan data apa pun menjadi
canon. Tidak ada perubahan OAuth legacy, nama repo, atau endpoint
`charmaine-mcp`.

## Visibility dan runtime

Antigravity yang terautentikasi resolve ke `surface_id: antigravity` dan
`persona_id: reina`. Prompt/body/metadata yang mengklaim Syzeline tidak mengubah
hasil tersebut. Unknown client tetap ditolak; account scope tetap berlaku.

Grant Syzeline dan Cryavelle tetap milik persona masing-masing. Reina tidak
mewarisi akses event atau private perception. Event hanya terlihat setelah grant
event untuk Reina diberikan eksplisit dalam account yang sesuai. Grant event
tidak memberikan akses perception persona lain. Jika administrator memberikan
perception grant, reader masih memerlukan akses event dan respons tetap membawa
owner asli, reader Reina, access basis, serta shared_event_id. Revoke berlaku
pada request berikutnya; request berjalan mengikuti snapshot transaksi.

Fixture integrasi tetap hanya memiliki perception Syzeline dan Cryavelle, tanpa
perception Reina. Tes menambah lalu mencabut grant fixture untuk membuktikan
isolasi; migration tidak memuat grant tersebut. Controller pengujian yang sudah
ada tetap hanya untuk stack lokal sekali pakai, tanpa privilege baru.

## Rollback konservatif

Rollback `supabase/rollbacks/20261203000000_reina_antigravity.sql` memeriksa
identity/name Reina dan mapping Antigravity yang tepat. Drift menggagalkan
rollback. Perception, event grant, perception grant, atau surface lain yang
mereferensikan Reina juga menggagalkannya. Data dependent tidak dihapus
otomatis.

Setelah guard lulus, rollback mengembalikan Antigravity ke Syzeline, lalu
menghapus identity Reina dalam transaksi yang sama. FK existing memakai ON
DELETE RESTRICT. FK tambahan RESTRICT/NO ACTION juga melindungi data; kegagalan
delete membatalkan perubahan mapping. Karena DELETE row tidak memiliki klausa
RESTRICT sendiri, rollback menolak schema dengan incoming identity FK
CASCADE/SET NULL/SET DEFAULT, bahkan jika belum berisi data. Tidak ada CASCADE
atau bypass constraint.

Administrator harus meninjau konfigurasi dan dependency baru terlebih dahulu;
jangan menghapusnya hanya agar rollback lolos. Hentikan penggunaan routing baru
sebelum rollback yang disengaja. Rollback mengubah resolusi semua client
Antigravity kembali ke Syzeline; tidak menghapus client registration/binding.

## Bukti pengujian

- `reina_antigravity_test.ts`: apply/replay, state tak terduga, kegagalan
  sesudah insert yang atomik, uniqueness, final mapping, spoofing klaim
  sintetis, default isolation, grant/revoke/account scope, ACL, rollback
  drift/dependency dan reapply.
- Snapshot seluruh row dan metadata schema sebelum/sesudah hanya mengizinkan dua
  perubahan yang diminta: penambahan Reina dan remapping Antigravity. Legacy,
  Syzeline/Cryavelle, event/perception, client bindings, grants, constraints,
  indexes, triggers, policies, fungsi, dan privileges lainnya tetap identik.
- Step 5/6 suites tetap menguji migration historis secara terpisah dengan label
  eksplisit. Integration runner sekarang memuat Step 6.5 dan selalu mengharapkan
  Antigravity → Reina. Tidak ada perubahan pada 67 tes MCP legacy.
- Pengujian dependency rollback memakai konfigurasi/FK sintetis, tanpa membuat
  autobiographical memory atau perception Reina.

PGlite memakai auth context sintetis. Integrasi Docker memakai OAuth/PKCE,
middleware verifier, PostgREST dan PostgreSQL nyata dengan client fixture.
Keduanya bukan bukti bahwa client Antigravity asli sudah terhubung sebagai
Reina.

## Gate dan pekerjaan berikutnya

Matriks aktif ada di [SURFACE_VERIFICATION.md](SURFACE_VERIFICATION.md). Blocker
keputusan nama/identity Antigravity sudah selesai; blocker staging, real client
identity/enrollment dan live verification masih berlaku. Tidak ada migration,
deploy, binding, grant, credential baru atau data yang dibuat pada production.
Key/akun ephemeral dari runner pengujian tetap fixture lokal yang dibuang.

Pemanggilan Syzeline sebagai subagent dari Antigravity/Codex adalah future work:
harus mempunyai jalur autentikasi/invocation yang eksplisit, tidak mengganti
caller Reina lewat prompt dan tidak membuat Syzeline duplikat. Step 6.5 tidak
mengimplementasikan subagent, enrollment asli, write path, atau Step 8.
