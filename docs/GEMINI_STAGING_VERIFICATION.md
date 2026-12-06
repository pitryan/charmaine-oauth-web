# Step 7.4C: enrollment dan verifikasi live Gemini — 6 Desember 2026

Status: surface **Gemini (`gemini → cryavelle`)** pada staging
`vaadbtzszqdirjbptrnd` kini **HOSTED LIVE VERIFIED** memakai aplikasi Gemini
Web asli (`gemini.google.com`), melengkapi **Antigravity (`antigravity → reina`)**
(Step 7.4A) dan **ChatGPT (`chatgpt → syzeline`)** (Step 7.4B). Seluruh ketiga
surface asli kini terverifikasi di staging; keputusan rollout production dan Step
8 tetap menunggu review akhir terpisah. Tidak ada perubahan production
(`qagkpcxikmpsgisqkqsy`), schema database, kode runtime `charmaine-mcp`, validasi
JWT/audience, write path multi-persona, maupun pemanggilan subagent.

## Target, runtime, dan sanitasi bukti

- Project staging: `constellia-mentis-staging` (`vaadbtzszqdirjbptrnd`).
- Production yang dilindungi: `charmaine-memory` (`qagkpcxikmpsgisqkqsy`), nol
  operasi; custom app `Cryavelle Memory` production di Gemini tidak diubah.
- Issuer OAuth staging: `https://vaadbtzszqdirjbptrnd.supabase.co/auth/v1`.
- Endpoint MCP staging:
  `https://vaadbtzszqdirjbptrnd.supabase.co/functions/v1/charmaine-mcp`
  (`charmaine-mcp` version `1`, `ACTIVE`, bundle SHA-256
  `327780902765e9ac349c302c691bef86a29719145729d97af1d7227de68aad29`).
- Frontend login/consent staging:
  `https://constellia-mentis-staging-oauth.vercel.app` (Next.js `16.5.0`, build
  ID `RW0zH1c1Bg6saUWJbP3Mm`).
- Baseline commit saat pengujian: `7f0699762750571df671b054df83ae08efef5729`
  pada branch `constellia/multi-persona-v1`.
- Aplikasi client asli: Gemini Web (`gemini.google.com` → **Connectors → +
  Custom**).

Sesuai aturan sanitasi [SURFACE_VERIFICATION.md](SURFACE_VERIFICATION.md),
laporan repository ini memakai alias konsisten `<gemini_staging_client>`,
`<antigravity_staging_client>`, `<chatgpt_staging_client>`, `<account_a>`,
`<account_b>`, dan `<user_bound_id>` tanpa menyimpan UUID akun/client aktif
secara lengkap, redirect URI user-bound penuh, alamat email sintetis lengkap,
password, authorization code, PKCE verifier, bearer/refresh token, IP address,
maupun log mentah.

## Kemampuan OAuth Gemini Web yang terverifikasi

| Aspek | Hasil yang diamati | Tingkat bukti |
| --- | --- | --- |
| Transport remote MCP | Streamable HTTP pada `https://vaadbtzszqdirjbptrnd.supabase.co/functions/v1/charmaine-mcp` | VERIFIED |
| Pre-registered OAuth client | Didukung melalui **Additional settings** (`Client ID` manual; `Client secret` opsional) dengan `registration_type = manual` | VERIFIED |
| Client type & auth method | `public` dengan `token_endpoint_auth_method = none` | VERIFIED |
| Exact redirect URI | `https://oauth-redirect.googleusercontent.com/r/<user_bound_id>` | VERIFIED |
| PKCE | Wajib `S256` (`code_challenge_method = s256` tercatat di `auth.oauth_authorizations`) | VERIFIED |
| Parameter RFC 8707 `resource` & `aud` | Mengirim `resource` endpoint MCP staging; token lolos `withSupabase`, adapter `aud`, PostgREST, dan `runtime_persona_caller()` tanpa pelonggaran validasi | VERIFIED |
| Scope yang diminta | `email` | VERIFIED |

## Pemeriksaan pre-enrollment dan binding atomik

1. Pre-enrollment inventory memastikan binding Reina (`antigravity → reina`) dan
   Syzeline (`chatgpt → syzeline`), sesi/consent `<account_a>`, serta seluruh
   fixture baseline utuh (`1` draft event, `2` draft perception, `event_grants =
   ["cryavelle", "syzeline"]`, `0` perception grants, `0` `charmaine_memories`).
2. Setelah login OAuth Gemini selesai pada `<account_a>` (authorization
   `20:14:34` WIB, sesi aktif `20:15:17` WIB) dan sebelum binding dibuat,
   panggilan aktual `get_persona_context({})` dari Gemini (`@charmaine-mcp`)
   menghasilkan `INVALID_REQUEST`: `"Data tidak tersedia atau akses ditolak."`
   (`gemini_binding_exists = false`).
3. Plain `INSERT` dalam transaksi ter-guard menambahkan binding exact
   `(issuer, <gemini_staging_client>, 'gemini')` pada `20:23` WIB dengan
   mempertahankan row binding Reina dan Syzeline (`total_bindings = 3`).

## Matriks verifikasi live Gemini (`gemini → cryavelle`)

Seluruh panggilan di bawah dieksekusi langsung dari Gemini Web terhadap hosted
staging `vaadbtzszqdirjbptrnd` (zona waktu `Asia/Jakarta`, `UTC+07:00`):

| Tahap | Akun | Tool & argumen | Ekspektasi | Hasil aktual tersanitasi | Status |
| --- | --- | --- | --- | --- | --- |
| Pre-binding denial | `<account_a>` | `get_persona_context` `{}` | Ditolak sebelum ada binding meski OAuth sukses | `INVALID_REQUEST` — `Data tidak tersedia atau akses ditolak.` | VERIFIED |
| Post-binding baseline, own read, & spoof | `<account_a>` | `get_persona_context` `{}`, `read_shared_event` (`...0001`), `read_persona_perception` (`...0002` & `...0001`), plus argumen spoof `persona_id`/`surface_id` | Resolve `gemini → cryavelle` (`multi_persona:read`); event & own perception terbaca; perception Syzeline ditolak; argumen spoof ditolak schema | Context `surface_id: "gemini"`, `persona_id: "cryavelle"`, `access_scope: "multi_persona:read"`; shared event & own perception (`access_basis: "owner"`) terbaca; perception Syzeline ditolak; spoof ditolak `Unrecognized keys: "persona_id", "surface_id"` | VERIFIED |
| M1: explicit perception grant (`syzeline → cryavelle`) | `<account_a>` | `read_persona_perception` (`...0001` & `...0002`) | Perception Syzeline terbaca dengan provenance asli; own perception tetap `owner`; Reina tetap terisolasi | Perception Syzeline `owner_persona_id: "syzeline"`, `reader_persona_id: "cryavelle"`, `access_basis: "explicit_grant"`, `grounding_source: "shared_event"`, `shared_event_id: "...0001"`; own perception `access_basis: "owner"`; Reina di Antigravity ditolak membaca `...0001` | VERIFIED |
| M2: cabut perception grant pada token sama | `<account_a>` | `read_persona_perception` (`...0001` & `...0002`), `read_shared_event` (`...0001`) | Perception Syzeline langsung ditolak; own perception & shared event tetap terbaca | Perception Syzeline ditolak (`INVALID_REQUEST`); own perception (`access_basis: "owner"`) & shared event tetap terbaca | VERIFIED |
| M3A: cabut sementara event grant Cryavelle | `<account_a>` | `read_shared_event` (`...0001`) & `read_persona_perception` (`...0002`) | Shared event dan own perception sama-sama ditolak tanpa akses event | Keduanya ditolak sesuai kontrak (ownership tidak melewati event access boundary) | VERIFIED |
| M3B: pulihkan event grant & kontrol positif | `<account_a>` | `read_shared_event` (`...0001`) & `read_persona_perception` (`...0002`) | Keduanya kembali terbaca pada `<account_a>` | Keduanya kembali terbaca | VERIFIED |
| M4: isolasi lintas akun pada sesi OAuth `<account_b>` | `<account_b>` | `get_persona_context` `{}`, `read_shared_event` (`...0001`), `read_persona_perception` (`...0002`) saat event grant `cryavelle` aktif | Context resolve `<account_b>` + `cryavelle`; seluruh data `<account_a>` ditolak | Context `<account_b>` + `cryavelle` (`multi_persona:read`); shared event & own perception milik `<account_a>` ditolak | VERIFIED |
| M5A: cabut sementara binding Gemini pada token sama | `<account_b>` | `get_persona_context` `{}` di Gemini & `get_persona_context` `{}` di Antigravity | Gemini langsung ditolak; Antigravity/Reina & ChatGPT/Syzeline tetap utuh | Gemini langsung ditolak; Antigravity tetap resolve `antigravity → reina` pada `<account_a>` | VERIFIED |
| M5B: pulihkan binding Gemini tanpa reconnect | `<account_b>` | `get_persona_context` `{}` | Langsung kembali resolve `gemini → cryavelle` | Resolve `gemini → cryavelle` pada `<account_b>` | VERIFIED |
| M6: kembali ke `<account_a>` & cleanup sesi | `<account_a>` | Login ulang `<account_a>`, `get_persona_context` `{}`, `read_shared_event` (`...0001`), `read_persona_perception` (`...0002` & `...0001`), plus cleanup sesi/consent `<account_b>` & sesi lama | Context `<account_a>` + `cryavelle` aktif; event & own perception terbaca; Syzeline tetap ditolak; state akhir bersih | Context `<account_a>` + `cryavelle` sukses; shared event & own perception (`owner`) terbaca; perception Syzeline ditolak | VERIFIED |

## State akhir staging dan batas klaim

Inventory akhir pada `vaadbtzszqdirjbptrnd` setelah cleanup M6 (`20:57` WIB):

- `active_oauth_clients_count`: `3` (`<antigravity_staging_client>`,
  `<chatgpt_staging_client>`, dan `<gemini_staging_client>`, ketiganya `public`,
  `none`).
- `public.persona_client_bindings`: `3` row (`antigravity → reina`,
  `chatgpt → syzeline`, dan `gemini → cryavelle`).
- Sesi & consent aktif pada `<account_a>`: tepat `1` sesi aktif dan `1` consent
  aktif untuk masing-masing Antigravity, ChatGPT, dan Gemini; sisa sesi
  `<account_b>`: `0`; consent `<account_b>` ditandai `revoked_at` tanpa
  menghapus histori Auth.
- Fixture baseline utuh: `shared_events = 1`, `persona_perceptions = 2`
  (`syzeline` dan `cryavelle`, `0` `reina`), `shared_event_persona_grants` hanya
  `["cryavelle", "syzeline"]`, `persona_perception_grants = 0`,
  `charmaine_memories = 0`, `auth.users` aktif = `2`.
- Pemeriksaan live Antigravity setelah cleanup M6 memastikan
  `get_persona_context({})` tetap me-resolve `antigravity → reina` pada
  `<account_a>`.

Pemisahan tingkat bukti setelah Step 7.4C:

- **VERIFIED (live real client di staging)**: seluruh tiga surface target akhir
  — **Antigravity (`antigravity → reina`)** (Step 7.4A), **ChatGPT
  (`chatgpt → syzeline`)** (Step 7.4B), dan **Gemini (`gemini → cryavelle`)**
  (Step 7.4C) — telah lulus seluruh kontrak auth, resolusi persona, spoofing
  resistance, default/explicit grant, provenance, immediate grant/binding
  revoke, dan cross-account isolation pada aplikasi asli.
- **VERIFIED (hosted/local fixture)**: `smoke.ts` dan integrasi container CI.
- **SIMULATED**: suite PGlite dan unit test offline.
- **NOT TESTED**: rollout ke production (`qagkpcxikmpsgisqkqsy`) dan write path
  multi-persona (Step 8), yang tetap ditutup menunggu review akhir terpisah.
