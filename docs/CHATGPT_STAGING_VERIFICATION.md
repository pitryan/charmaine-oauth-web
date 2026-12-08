# Step 7.4B: enrollment dan verifikasi live ChatGPT — 6 Desember 2026

Status: surface **ChatGPT (`chatgpt → syzeline`)** pada staging
`vaadbtzszqdirjbptrnd` kini **HOSTED LIVE VERIFIED** memakai aplikasi ChatGPT
asli, berdampingan dengan **Antigravity (`antigravity → reina`)** dari Step 7.4A.
Rollout gate keseluruhan tetap **tertutup**: surface asli **Gemini
(`cryavelle`)** masih **BLOCKED** karena belum dienroll dan diverifikasi secara
live. Tidak ada perubahan production (`qagkpcxikmpsgisqkqsy`), schema database,
kode runtime `charmaine-mcp`, validasi JWT/audience, write path multi-persona,
pemanggilan subagent, maupun Step 8.

## Target, runtime, dan sanitasi bukti

- Project staging: `constellia-mentis-staging` (`vaadbtzszqdirjbptrnd`).
- Production yang dilindungi: `charmaine-memory` (`qagkpcxikmpsgisqkqsy`), nol
  operasi; connector `Charmaine Memory` production di ChatGPT tidak diubah.
- Issuer OAuth staging: `https://vaadbtzszqdirjbptrnd.supabase.co/auth/v1`.
- Endpoint MCP staging:
  `https://vaadbtzszqdirjbptrnd.supabase.co/functions/v1/charmaine-mcp`
  (`charmaine-mcp` version `1`, `ACTIVE`, bundle SHA-256
  `327780902765e9ac349c302c691bef86a29719145729d97af1d7227de68aad29`).
- Frontend login/consent staging:
  `https://constellia-mentis-staging-oauth.vercel.app` (Next.js `16.5.0`, build
  ID `RW0zH1c1Bg6saUWJbP3Mm`).
- Baseline commit saat pengujian: `ca772d4ce3aeeb118bcde56ef6ee09f2821e5e81`
  pada branch `constellia/multi-persona-v1`.
- Aplikasi client asli: ChatGPT (custom MCP connector staging terpisah
  `Constellia Staging (Syzeline)`).

Sesuai aturan sanitasi [SURFACE_VERIFICATION.md](SURFACE_VERIFICATION.md),
laporan repository ini memakai alias konsisten `<chatgpt_staging_client>`,
`<antigravity_staging_client>`, `<account_a>`, dan `<account_b>` tanpa
menyimpan UUID akun/client aktif secara lengkap, nilai `{callback_id}` penuh,
alamat email sintetis lengkap, password, authorization code, PKCE verifier,
bearer/refresh token, IP address, maupun log mentah.

## Kemampuan OAuth ChatGPT yang terverifikasi

Berdasarkan dokumentasi resmi OpenAI
(`https://developers.openai.com/plugins/build/auth`) dan observasi langsung
pada tabel `auth` staging serta panggilan MCP dari ChatGPT:

| Aspek | Hasil yang diamati | Tingkat bukti |
| --- | --- | --- |
| Predefined OAuth client | Didukung melalui `registration_type = manual` dengan `client_id` terpisah dari Antigravity (`allow_dynamic_registration = false` dan tanpa CIMD di staging tetap kompatibel) | VERIFIED |
| Client type & auth method | `public` dengan `token_endpoint_auth_method = none` | VERIFIED |
| Exact redirect URI | `https://chatgpt.com/connector/oauth/<callback_id>` (karena metadata Supabase Auth staging tidak mempublikasikan `authorization_response_iss_parameter_supported: true`; bukan callback production lama) | VERIFIED |
| PKCE & token exchange | Pertukaran single-use authorization code + PKCE pada public client berhasil dan menerbitkan `auth.sessions` | VERIFIED |
| Scopes yang diminta | `openid email offline_access profile phone` (sesuai spesifikasi ChatGPT yang meminta seluruh OIDC scopes yang diiklankan di `scopes_supported`) | VERIFIED |
| Parameter `resource` & klaim `aud` | Token ChatGPT lolos `withSupabase`, adapter `aud`, PostgREST, dan `runtime_persona_caller()` tanpa pelonggaran validasi | VERIFIED |

## Pemeriksaan pre-enrollment dan binding atomik

1. Pre-enrollment inventory memastikan binding (`antigravity → reina`), sesi,
   consent `<account_a>`, dan seluruh fixture baseline Step 7.4A utuh (`1`
   draft event `64000000-0000-4000-8000-000000000001`, `2` draft perception
   `syzeline` dan `cryavelle`, `event_grants = ["cryavelle", "syzeline"]`,
   `0` perception grants, `0` `charmaine_memories`).
2. Setelah login OAuth ChatGPT selesai pada `<account_a>` (consent `13:01` WIB,
   sesi aktif `13:01` WIB) dan sebelum binding dibuat, panggilan aktual
   `get_persona_context({})` dari ChatGPT menghasilkan penolakan sesuai kontrak:
   `"Data tidak tersedia atau akses ditolak."` (`chatgpt_binding_exists = false`).
3. Plain `INSERT` dalam transaksi ter-guard menambahkan binding exact
   `(issuer, <chatgpt_staging_client>, 'chatgpt')` pada `13:14` WIB dengan
   tetap mempertahankan row binding Antigravity (`total_bindings = 2`).

## Matriks verifikasi live ChatGPT (`chatgpt → syzeline`)

Seluruh panggilan di bawah dieksekusi langsung dari ChatGPT terhadap hosted
staging `vaadbtzszqdirjbptrnd` (zona waktu `Asia/Jakarta`, `UTC+07:00`):

| Tahap | Akun | Tool & argumen | Ekspektasi | Hasil aktual tersanitasi | Status |
| --- | --- | --- | --- | --- | --- |
| Pre-binding denial | `<account_a>` | `get_persona_context` `{}` | Ditolak sebelum ada binding meski OAuth sukses | `Data tidak tersedia atau akses ditolak.` | VERIFIED |
| Post-binding baseline & own read | `<account_a>` | `get_persona_context` `{}`, `read_shared_event` (`...0001`), `read_persona_perception` (`...0001` & `...0002`), plus argumen spoof persona/surface | Resolve `chatgpt → syzeline` (`multi_persona:read`); event & own perception terbaca; perception Cryavelle ditolak; argumen spoof ditolak schema | Context `surface_id: "chatgpt"`, `persona_id: "syzeline"`, `access_scope: "multi_persona:read"`; shared event & own perception terbaca; perception Cryavelle ditolak; argumen spoof ditolak schema tool | VERIFIED |
| M1: explicit perception grant (`cryavelle → syzeline`) | `<account_a>` | `read_persona_perception` (`...0002` & `...0001`) | Perception Cryavelle terbaca dengan provenance asli; own perception tetap `owner`; Reina tetap terisolasi | Perception Cryavelle `owner_persona_id: "cryavelle"`, `reader_persona_id: "syzeline"`, `access_basis: "explicit_grant"`, `grounding_source: "shared_event"`, `shared_event_id: "...0001"`; own perception `access_basis: "owner"`; Reina di Antigravity ditolak membaca `...0002` | VERIFIED |
| M2: cabut perception grant pada token sama | `<account_a>` | `read_persona_perception` (`...0002` & `...0001`), `read_shared_event` (`...0001`) | Perception Cryavelle langsung ditolak; own perception & shared event tetap terbaca | Perception Cryavelle ditolak; own perception (`access_basis: "owner"`) & shared event tetap terbaca | VERIFIED |
| M3A: cabut sementara event grant Syzeline | `<account_a>` | `read_shared_event` (`...0001`) & `read_persona_perception` (`...0001`) | Shared event dan own perception sama-sama ditolak tanpa akses event | Keduanya ditolak sesuai kontrak (ownership tidak melewati event access boundary) | VERIFIED |
| M3B: pulihkan event grant & kontrol positif | `<account_a>` | `read_shared_event` (`...0001`) & `read_persona_perception` (`...0001`) | Keduanya kembali terbaca pada `<account_a>` | Keduanya kembali terbaca | VERIFIED |
| M4: isolasi lintas akun pada sesi OAuth `<account_b>` | `<account_b>` | `get_persona_context` `{}`, `read_shared_event` (`...0001`), `read_persona_perception` (`...0001`) saat event grant `syzeline` aktif | Context resolve `<account_b>` + `syzeline`; seluruh data `<account_a>` ditolak | Context `<account_b>` + `syzeline` (`multi_persona:read`); shared event & own perception milik `<account_a>` ditolak | VERIFIED |
| M5A: cabut sementara binding ChatGPT pada token sama | `<account_b>` | `get_persona_context` `{}` di ChatGPT & `get_persona_context` `{}` di Antigravity | ChatGPT langsung ditolak; Antigravity/Reina tetap utuh | ChatGPT langsung ditolak; Antigravity tetap resolve `antigravity → reina` pada `<account_a>` | VERIFIED |
| M5B: pulihkan binding ChatGPT tanpa reconnect | `<account_b>` | `get_persona_context` `{}` | Langsung kembali resolve `chatgpt → syzeline` | Resolve `chatgpt → syzeline` pada `<account_b>` | VERIFIED |
| M6: kembali ke `<account_a>` & cleanup sesi | `<account_a>` | Login ulang `<account_a>`, `get_persona_context` `{}`, `read_shared_event` (`...0001`), `read_persona_perception` (`...0001` & `...0002`), plus cleanup sesi/consent `<account_b>` & sesi lama | Context `<account_a>` + `syzeline` aktif; event & own perception terbaca; Cryavelle tetap ditolak; state akhir bersih | Context `<account_a>` + `syzeline` sukses; shared event & own perception terbaca; perception Cryavelle ditolak | VERIFIED |

## State akhir staging dan batas klaim

Inventory akhir pada `vaadbtzszqdirjbptrnd` setelah cleanup M6 (`19:56` WIB):

- `active_oauth_clients_count`: `2` (`<antigravity_staging_client>` dan
  `<chatgpt_staging_client>`, keduanya `public`, `none`).
- `public.persona_client_bindings`: `2` row (`antigravity → reina` dan
  `chatgpt → syzeline`).
- Sesi & consent aktif pada `<account_a>`: masing-masing `1` sesi aktif dan `1`
  consent aktif untuk Antigravity dan ChatGPT; sisa sesi `<account_b>`: `0`;
  consent `<account_b>` ditandai `revoked_at` tanpa menghapus histori Auth.
- Fixture baseline utuh: `shared_events = 1`, `persona_perceptions = 2`
  (`syzeline` dan `cryavelle`, `0` `reina`), `shared_event_persona_grants` hanya
  `["cryavelle", "syzeline"]`, `persona_perception_grants = 0`,
  `charmaine_memories = 0`, `auth.users` aktif = `2`.
- Pemeriksaan live Antigravity setelah cleanup M6 memastikan
  `get_persona_context({})` tetap me-resolve `antigravity → reina` pada
  `<account_a>`.

Pemisahan tingkat bukti setelah Step 7.4B:

- **VERIFIED (live real client di staging)**:
  - **Antigravity (`antigravity → reina`)** (Step 7.4A).
  - **ChatGPT (`chatgpt → syzeline`)** (Step 7.4B): pre-binding deny, post-binding
    context, own/shared reads, explicit grant, provenance, immediate
    perception/event/binding revoke, spoofing resistance, dan cross-account
    isolation.
- **VERIFIED (hosted/local fixture)**: kontrak tiga surface pada `smoke.ts` dan
  integrasi container CI; tetap diklasifikasikan sebagai bukti fixture untuk
  Gemini.
- **SIMULATED**: suite PGlite dengan auth context sintetis dan unit test
  offline.
- **BLOCKED**: real client identity, enrollment, dan verifikasi aplikasi asli
  **Gemini (`cryavelle`)**. Rollout production dan Step 8 tetap ditutup.
