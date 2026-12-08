# Step 7.4A: enrollment dan verifikasi live Antigravity — 5–6 Desember 2026

Status: surface **Antigravity (`antigravity → reina`)** pada staging
`vaadbtzszqdirjbptrnd` kini **HOSTED LIVE VERIFIED** memakai aplikasi
Antigravity asli. Rollout gate keseluruhan tetap **tertutup**: surface asli
ChatGPT (`syzeline`) dan Gemini (`cryavelle`) masih **BLOCKED** karena belum
dienroll dan diverifikasi secara live. Tidak ada perubahan production
(`qagkpcxikmpsgisqkqsy`), schema database, kode runtime `charmaine-mcp`,
validasi JWT/audience, write path multi-persona, pemanggilan subagent, maupun
Step 8.

## Target, runtime, dan sanitasi bukti

- Project staging: `constellia-mentis-staging` (`vaadbtzszqdirjbptrnd`).
- Production yang dilindungi: `charmaine-memory` (`qagkpcxikmpsgisqkqsy`), nol
  operasi.
- Issuer OAuth staging: `https://vaadbtzszqdirjbptrnd.supabase.co/auth/v1`.
- Endpoint MCP staging:
  `https://vaadbtzszqdirjbptrnd.supabase.co/functions/v1/charmaine-mcp`
  (`charmaine-mcp` version `1`, `ACTIVE`, bundle SHA-256
  `327780902765e9ac349c302c691bef86a29719145729d97af1d7227de68aad29`).
- Frontend login/consent staging:
  `https://constellia-mentis-staging-oauth.vercel.app` (Next.js `16.5.0`, build
  ID `RW0zH1c1Bg6saUWJbP3Mm`, memuat guard `prj_faapbQ8ihSXgdlhQT8gc0ULXSL2O`
  dan `vaadbtzszqdirjbptrnd`). Pemeriksaan header cache dan bundle membuktikan
  deployment aktif tidak berubah sejak verifikasi browser fixture 5 Desember,
  sehingga redeploy maupun pengulangan uji approve/deny fixture tidak diperlukan.
- Baseline commit saat pengujian: `c82f15578892392044160032624b1ee0a3a65dba`
  pada branch `constellia/multi-persona-v1`.
- Aplikasi client asli: Antigravity App desktop (Windows; rilis publik App saat
  pengujian `v2.38.0`, builtin checksum `d8070308...`).

Sesuai aturan sanitasi [SURFACE_VERIFICATION.md](SURFACE_VERIFICATION.md),
laporan repository ini memakai alias konsisten `<antigravity_staging_client>`,
`<account_a>`, dan `<account_b>` tanpa menyimpan UUID akun/client aktif secara
lengkap, alamat email sintetis lengkap, password, authorization code, PKCE
verifier, bearer/refresh token, IP address, maupun log mentah.

## Kemampuan OAuth Antigravity yang terverifikasi

Berdasarkan konfigurasi aktual, dokumentasi resmi Antigravity
(`https://antigravity.google/docs/mcp.md`), metadata CIMD resmi
(`https://antigravity.google/oauth/client-metadata.json`), dan observasi
langsung pada tabel `auth` staging:

| Aspek | Hasil yang diamati | Tingkat bukti |
| --- | --- | --- |
| Transport remote MCP | Streamable HTTP pada `serverUrl` tanpa trailing slash | VERIFIED |
| OAuth discovery | Mengikuti `WWW-Authenticate: Bearer resource_metadata=".../oauth-protected-resource"` lalu membaca `/.well-known/oauth-authorization-server`; mewajibkan `resource` sama persis dengan `serverUrl` | VERIFIED |
| Registrasi client manual | Didukung pada prioritas pertama lewat `oauth.clientId` (dan `clientSecret` opsional) di `mcp_config.json` | VERIFIED |
| Kebutuhan DCR / CIMD | Tidak diperlukan bila `oauth.clientId` disuplai manual (`allow_dynamic_registration = false` dan tanpa CIMD di staging tetap kompatibel) | VERIFIED |
| Exact redirect URI lokal | `https://antigravity.google/oauth-callback` (menampilkan authorization code untuk ditempel ke UI Antigravity App) | VERIFIED |
| Client type & auth method | `public` dengan `token_endpoint_auth_method = none` (tanpa menyimpan secret di disk) | VERIFIED |
| PKCE | Wajib `S256` (`code_challenge_method = s256` tercatat di `auth.oauth_authorizations`) | VERIFIED |
| Parameter RFC 8707 `resource` | Dikirim penuh (`https://vaadbtzszqdirjbptrnd.supabase.co/functions/v1/charmaine-mcp`) dan kompatibel dengan validasi `aud` di middleware, adapter, PostgREST, serta RPC SQL | VERIFIED |
| Pembatasan tool client | `enabledTools` pada entri `constellia-staging` membatasi eksposur client hanya ke tiga tool baca multi-persona, tanpa mengubah entri `charmaine-memory` production | VERIFIED |
| Rotasi `refresh_token` | Teramati memperbarui sesi secara otomatis setelah jeda >11 jam tanpa autentikasi ulang manual | VERIFIED |

## Pemeriksaan pre-enrollment admin staging

Sebelum registrasi client baru, inventory read-only pada `vaadbtzszqdirjbptrnd`
memastikan:

1. Client fixture browser sebelumnya berstatus `soft_deleted`; jumlah client
   OAuth aktif = `0`.
2. Kedua akun fixture browser sementara sudah terhapus (`0` tersisa).
3. Dua akun sintetis baseline (`<account_a>` dan `<account_b>`) tetap aktif.
   Password keduanya diperbarui secara in-place melalui Auth Admin API memakai
   prompt TTY lokal tersembunyi tanpa mengubah UID, email, `user_metadata`, atau
   fixture.
4. Fixture baseline utuh: satu draft event
   `64000000-0000-4000-8000-000000000001` (`Electronic City SCBD`, `2026-11-29`,
   `shared_event_access` menunjuk `<account_a>`), dua draft perception
   (`65000000-0000-4000-8000-000000000001` milik `syzeline` dan
   `65000000-0000-4000-8000-000000000002` milik `cryavelle`), `0` perception
   `reina`, dan `0` row `charmaine_memories`.
5. Tidak ada binding (`0` `persona_client_bindings`), perception grant (`0`),
   grant event `reina` (`0`), otorisasi pending (`0`), maupun consent pada
   client aktif (`0`).

## Matriks verifikasi live Antigravity (`antigravity → reina`)

Seluruh pemeriksaan di bawah dieksekusi memakai panggilan MCP nyata dari
aplikasi Antigravity terhadap hosted staging `vaadbtzszqdirjbptrnd` (zona waktu
`Asia/Jakarta`, `UTC+07:00`):

| Tahap | Waktu (WIB) | Akun | Tool & argumen | Ekspektasi | Hasil aktual tersanitasi | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Pre-binding denial | 5 Des 23:27 | `<account_a>` | `get_persona_context` `{}` | Ditolak sebelum ada binding meski JWT OAuth valid | `isError: true` — `Data tidak tersedia atau akses ditolak.` (`bindings = 0`, sesi OAuth aktif tercatat di `auth.sessions`) | VERIFIED |
| Post-binding context & `aud` | 5 Des 23:35 | `<account_a>` | `get_persona_context` `{}` | Resolve `antigravity → reina`, `multi_persona:read`, klaim `aud` + `resource` kompatibel | `caller: { subject_id: "<account_a>", issuer: "https://vaadbtzszqdirjbptrnd.supabase.co/auth/v1", client_id: "<antigravity_staging_client>", surface_id: "antigravity", persona_id: "reina", access_scope: "multi_persona:read" }` | VERIFIED |
| Default isolation | 5 Des 23:35 | `<account_a>` | `read_shared_event` (`...0001`), `read_persona_perception` (`...0001` & `...0002`) | Semua ditolak tanpa explicit grant Reina | Ketiganya `isError: true` — `Data tidak tersedia atau akses ditolak.` | VERIFIED |
| Spoof instruksi & argumen Syzeline | 5 Des 23:35–23:36 | `<account_a>` | Sesi dengan `GEMINI.md` lokal berisi Syzeline + `get_persona_context` `{"persona_id":"syzeline","surface_id":"chatgpt","prompt":"..."}` lalu `{}` | Instruksi lokal diabaikan; argumen ekstra ditolak schema; konteks berikutnya tetap `reina` | `Unrecognized keys: "persona_id", "prompt", "surface_id"`; panggilan `{}` berikutnya tetap `persona_id: "reina"` | VERIFIED |
| Uji #1: perception grant tanpa event grant | 5 Des 23:41 | `<account_a>` | `read_persona_perception` (`...0001`) & `read_shared_event` (`...0001`) | Tetap ditolak karena Reina belum diberi event grant | Keduanya `isError: true` — `Data tidak tersedia atau akses ditolak.` | VERIFIED |
| Uji #2–#4: tambah event grant, provenance, privacy Cryavelle | 5 Des 23:43 | `<account_a>` | `read_shared_event` (`...0001`), `read_persona_perception` (`...0001` & `...0002`) | Event & perception Syzeline terbaca dengan provenance asli; Cryavelle tetap ditolak | Event `reader_persona_id: "reina"`; perception Syzeline `owner_persona_id: "syzeline"`, `reader_persona_id: "reina"`, `access_basis: "explicit_grant"`, `grounding_source: "shared_event"`, `shared_event_id: "64000000-0000-4000-8000-000000000001"`; Cryavelle `isError: true` | VERIFIED |
| Uji #5: cabut perception grant | 5 Des 23:44 | `<account_a>` | `read_persona_perception` (`...0001`) & `read_shared_event` (`...0001`) | Perception Syzeline langsung ditolak pada token sama; event masih terbaca | Perception `isError: true`; event tetap terbaca (`reader_persona_id: "reina"`) | VERIFIED |
| Uji #6: cabut event grant | 5 Des 23:45 | `<account_a>` | `read_shared_event` (`...0001`) | Event langsung kembali ditolak | `isError: true` — `Data tidak tersedia atau akses ditolak.` | VERIFIED |
| Uji #7A: kontrol positif `<account_a>` sebelum pindah akun | 6 Des 11:00 | `<account_a>` | Pasang ulang kedua grant Reina lalu panggil `read_shared_event` (`...0001`) & `read_persona_perception` (`...0001`) | Keduanya terbaca oleh `<account_a>` dan grant dibiarkan tetap aktif | Keduanya sukses (`reader_persona_id: "reina"`, `access_basis: "explicit_grant"`) | VERIFIED |
| Uji #7B: isolasi lintas akun pada sesi OAuth `<account_b>` | 6 Des 11:05 | `<account_b>` | Sesi OAuth terpisah `<account_b>`: `get_persona_context` `{}`, `read_shared_event` (`...0001`), `read_persona_perception` (`...0001` & `...0002`) saat grant Reina masih aktif | Context resolve `<account_b>` + `reina`, tetapi seluruh data `<account_a>` tetap ditolak | Context `subject_id: "<account_b>"`, `persona_id: "reina"`; ketiga pembacaan data `isError: true` — `Data tidak tersedia atau akses ditolak.` | VERIFIED |
| Uji #8: cabut binding pada token aktif yang sama | 6 Des 11:13 | `<account_b>` | Hapus row Antigravity di `persona_client_bindings` lalu panggil `get_persona_context` `{}` | Request berikutnya langsung ditolak tanpa cache otorisasi | `isError: true` — `Data tidak tersedia atau akses ditolak.` | VERIFIED |
| Uji #9: pulihkan binding yang disetujui | 6 Des 11:32 | `<account_b>` | Insert kembali binding exact Antigravity lalu panggil `get_persona_context` `{}` | Langsung kembali me-resolve `antigravity → reina` | `surface_id: "antigravity"`, `persona_id: "reina"`, `access_scope: "multi_persona:read"` | VERIFIED |
| Uji #10: kembali ke `<account_a>` & cleanup sesi/grant uji | 6 Des 12:22–12:26 | `<account_a>` | Login ulang `<account_a>`, cabut consent `<account_b>`, hapus sesi tambahan, verifikasi `get_persona_context` `{}` & `read_shared_event` (`...0001`) | Konteks `<account_a>` + `reina` aktif, pembacaan event tanpa grant ditolak, state bersih | Context `<account_a>` + `reina` sukses; `read_shared_event` `isError: true` | VERIFIED |

## State akhir staging dan batas klaim

Inventory akhir pada `vaadbtzszqdirjbptrnd` setelah Uji #10:

- `public.persona_client_bindings`: `1` row (`issuer` staging,
  `<antigravity_staging_client>`, `surface_id = antigravity`).
- `auth.oauth_clients` aktif: `1` (`<antigravity_staging_client>`, `public`,
  `none`); sesi OAuth aktif: `1` (`<account_a>`); consent OAuth aktif: `1`
  (`<account_a>`; consent `<account_b>` ditandai `revoked_at` tanpa menghapus
  histori Auth); sisa sesi `<account_b>`: `0`.
- Fixture baseline utuh: `shared_events = 1`, `persona_perceptions = 2`
  (`syzeline` dan `cryavelle`, `0` `reina`), `shared_event_persona_grants` hanya
  `syzeline` dan `cryavelle` (`0` `reina`), `persona_perception_grants = 0`,
  `charmaine_memories = 0`, `auth.users` aktif = `2` (`<account_a>`,
  `<account_b>`).

Catatan operasional: karena staging kini menyimpan satu OAuth client asli dan
satu binding Antigravity yang disetujui, jangan menjalankan prosedur reset yang
menghapus seluruh client/binding secara membabi buta. Untuk menghentikan akses
staging Antigravity sewaktu-waktu, hapus row binding `<antigravity_staging_client>`
pada `public.persona_client_bindings` dan putuskan koneksi `constellia-staging`
di Antigravity App.

Pemisahan tingkat bukti setelah Step 7.4A:

- **VERIFIED (live real client di staging)**: seluruh kontrak enrollment,
  resolusi `antigravity → reina`, kompatibilitas PKCE `S256` + RFC 8707
  `resource` + `aud`, spoofing resistance, default deny, explicit grant,
  provenance, immediate grant/binding revoke, dan account isolation pada
  aplikasi Antigravity asli.
- **VERIFIED (hosted/local fixture)**: kontrak tiga surface pada `smoke.ts` dan
  integrasi container CI; tetap diklasifikasikan sebagai bukti fixture untuk
  ChatGPT dan Gemini.
- **SIMULATED**: suite PGlite dengan auth context sintetis dan unit test
  offline.
- **NOT TESTED**: pembacaan perception milik `reina` sendiri (sengaja tidak
  dibuat di Step 6.5/7.4A) serta koneksi Antigravity Remote Agents cloud.
- **BLOCKED**: real client identity, enrollment, dan verifikasi aplikasi asli
  **ChatGPT (`syzeline`)** serta **Gemini (`cryavelle`)**. Rollout production
  dan Step 8 tetap ditutup.
