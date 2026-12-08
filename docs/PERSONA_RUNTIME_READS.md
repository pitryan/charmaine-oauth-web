# Step 6: runtime read-only multi-persona

Catatan versi: mapping ChatGPT/Antigravity ke Syzeline di dokumen Step 6 ini
adalah baseline historis. [Step 6.5](REINA_ANTIGRAVITY.md) mengubah target
Antigravity menjadi Reina Kirana melalui migration baru, tanpa mengubah adapter
atau resolver. Matriks terkini ada di [Step 7](SURFACE_VERIFICATION.md).

Status: implementasi pada `constellia/multi-persona-v1`, untuk review dan stack
uji sekali pakai. Tidak ada migration/deployment production atau Step 7.

## Alur kepercayaan

`Bearer JWT → withSupabase(auth: user) → jwtClaims terverifikasi + klien pengguna
request yang sama → adapter MCP → PostgREST → runtime RPC → helper Step 5`.

`withOAuthProtectedResource()` menyediakan discovery/challenge; pemeriksaan
signature dilakukan oleh verifier JWT di `@supabase/server` yang dikunci
lockfile. Verifier memakai JWKS, memeriksa signature dan expiry bila ada.
Adapter baru mewajibkan `sub` UUID, `iss`, `client_id`, role `authenticated`,
expiry numerik yang belum lewat, serta audience `authenticated` (string atau
anggota array string). RPC memeriksa ulang klaim tersebut; issuer/client harus
terdaftar dalam binding Step 5. Middleware legacy tidak diubah atau dianggap
otomatis memvalidasi audience/issuer yang diharapkan aplikasi.

Persona hanya berasal dari `persona_client_bindings(issuer, client_id)` dan
`persona_surfaces`: ChatGPT/Antigravity → Syzeline, Gemini → Cryavelle. Nama
aplikasi saat registrasi OAuth, prompt, metadata, body, dan header pilihan
caller tidak mendaftarkan binding atau memilih persona. Binding harus
dikonfigurasi oleh administrator yang dipercaya setelah memverifikasi identitas
client. Client ID publik bukan bukti platform fisik atau attestation perangkat;
keamanan juga bergantung pada issuer, registrasi client/redirect, PKCE, dan
perlindungan token.

## Kontrak MCP

| Tool                      | Argumen              | Hasil JSON di konten teks      |
| ------------------------- | -------------------- | ------------------------------ |
| `get_persona_context`     | `{}`                 | `kind`, `caller`               |
| `read_shared_event`       | `event_id` UUID      | `kind`, `caller`, `event`      |
| `read_persona_perception` | `perception_id` UUID | `kind`, `caller`, `perception` |

Ketiganya `readOnlyHint: true`, menerima schema strict, tanpa argumen
impersonasi. `caller` berisi `subject_id`, `issuer`, `client_id`, `surface_id`,
`persona_id`, dan `access_scope: multi_persona:read`. Scope tersebut label
capability aplikasi, bukan klaim bahwa issuer menerbitkan scope OAuth baru.

Event mempertahankan fakta, tanggal/lokasi/participants, status draft/canon,
created_at, serta reader persona. Perception mempertahankan `owner_persona_id`,
`reader_persona_id`, `shared_event_id`, `grounding_source: shared_event`,
`access_basis: owner | explicit_grant`, interpretation, status, dan created_at.
Adapter memvalidasi respons serta kecocokan account/client/reader dan target ID.
Tidak ada fallback ke legacy atau perubahan pemilik berdasarkan pembaca.

Private perception memerlukan akses event dan ownership persona. Explicit share
tetap memerlukan akses event; berbagi event sendiri tidak membagikan perception.
Account dibatasi pasangan issuer + subject Step 5. Binding/grant dibaca ulang
setiap request, tanpa cache otorisasi. Revoke berlaku pada request berikutnya;
request yang sedang berjalan mengikuti snapshot transaksi database.

Missing, forbidden, malformed RPC result, dan kegagalan RPC menghasilkan pesan
generik yang sama. Token yang ditolak verifier menghasilkan HTTP 401. Argumen
yang tidak sesuai schema dapat ditolak pada level protokol MCP.

## Database dan rollback

Migration `20261202040000_persona_runtime_reads.sql` menambahkan tiga fungsi:
`runtime_persona_caller()`, `runtime_read_shared_event(uuid)`, dan
`runtime_read_persona_perception(uuid)`. Ketiganya STABLE SECURITY DEFINER,
search_path tetap `pg_catalog`, seluruh object aplikasi memakai nama
berkualifikasi, tanpa SQL dinamis. Hanya `authenticated` memperoleh EXECUTE.
Tidak ada grant tabel, policy baru, perubahan helper Step 5, atau akses
service-role/PUBLIC/anon.

Elevation terbatas ini diperlukan agar pengguna dapat membaca hasil pemeriksaan
Step 5 tanpa memperoleh akses ke tabel/binding/helper internal. PostgREST harus
memverifikasi JWT sebelum menetapkan auth context. Fungsi SQL bukan verifier
kriptografis; superuser/administrator database berada di luar threat boundary.

Tidak ada tabel baru atau perubahan row/schema/ACL legacy maupun Step 2–5. Tidak
ada write tool multi-persona, promosi canon otomatis, atau seed production. Tool
legacy yang sudah ada mempertahankan perilakunya.

Rollback menghapus hanya tiga fungsi baru dalam transaksi, memakai RESTRICT.
Dependensi eksternal menggagalkan seluruh rollback, termasuk penghapusan fungsi
yang sudah dicoba sebelumnya. SQL `BEGIN ATOMIC` pada read wrappers merekam
dependensi katalog pada helper Step 5, sehingga helper tidak bisa dibuang
diam-diam. Nonaktifkan consumer runtime lebih dahulu; RESTRICT tidak mendeteksi
aplikasi eksternal. Tidak ada data Step 6 yang perlu dibuang. Setelah rollback,
tool baru yang masih terpasang akan menolak akses secara generik.

## Verifikasi dan batas bukti

- `tests/identity-registry/persona_runtime_reads_test.ts`: migration/rollback
  sebenarnya dalam PGlite, snapshot row dan definisi/grant/policy/trigger lama,
  mapping, isolasi, grant/revoke, API privileges, dan dependency rollback. Auth
  context di sini disimulasikan; ini bukan bukti signature JWT.
- `persona_reads_test.ts`: adapter dengan RPC sintetis, fail-closed, output
  owner/reader/provenance, penolakan spoof, serta tanpa cache otorisasi.
- `persona_auth_test.ts`: middleware `@supabase/server` sebenarnya dengan ES256
  dan JWKS lokal sintetis; signature salah, expired/malformed, audience salah,
  dan expiry hilang. Tidak memakai jaringan/akun production. Task `test:auth`
  mengizinkan environment untuk konfigurasi fake middleware, tetapi menolak
  network, file read/write, dan subprocess saat test berjalan.
- `tests/integration/persona_runtime_test.ts`: stack Supabase Docker sementara,
  migration Step 2–6 sebenarnya, OAuth authorization-code/PKCE nyata, client dan
  akun uji baru, bearer middleware, MCP HTTP, PostgREST, dan PostgreSQL nyata.
  Menguji tiga surface, private/shared reads, spoof body/header, client tidak
  dikenal, cross-account, grant/revoke dengan token sama, direct RPC/table
  access, JWT negatif, serta snapshot sumber tidak berubah. Suite legacy tetap
  dijalankan.

POC memakai fixture sintetis Electronic City SCBD 29 November 2026: satu event,
dua perception draft berbeda, private dahulu, lalu explicit share Syzeline ke
Cryavelle. Output tetap owner Syzeline/reader Cryavelle. Ini bukan validasi
historis kejadian atau data production.

Integration runner memberi service-role **lokal sementara** kepada proses uji
persona terpisah untuk mengatur/revoke fixture. Private signing key tidak
diteruskan. Migration grant controller hanya ada di
`tests/integration/supabase/`, bukan folder migration production. Semua request
actor memakai token OAuth pengguna; suite legacy tidak menerima service-role.
Runner menolak remote Docker, URL selain loopback, dan environment kredensial
hosted.

CI menjalankan check/test/lint/fmt, tes middleware, dan integrasi Docker tanpa
deployment. Host Windows pengembangan tidak memiliki Docker; hasil integrasi
penuh harus berasal dari CI, bukan disimpulkan dari tes lokal.

## Ditunda

Production enrollment client/issuer, rollout migration/runtime, uji klien asli
ChatGPT/Gemini/Antigravity dan browser consent, MCP write multi-persona, UI
grant, search/list multi-persona, serta Step 7. Provenance masih satu primary
event; konteks tambahan, version history, dan validasi kebenaran prosa belum
didukung. Legacy tidak dimigrasi atau ditafsirkan ulang;
backend/repo/perspective tidak di-rename. Isolasi data dan atribusi output tidak
menjamin model selalu berbicara dengan persona yang benar.
