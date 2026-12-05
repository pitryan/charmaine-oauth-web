# Hosted staging browser verification — 5 Desember 2026

Status: login/consent browser staging dengan **client fixture** telah diamati;
rollout gate tetap tertutup. Real client identity, enrollment dan live surface
ChatGPT/Syzeline, Gemini/Cryavelle, Antigravity/Reina masih BLOCKED. Tidak ada
Step 8, production deployment, migration, perubahan grants atau binding baru.

## Target dan sumber bukti

- Supabase staging: `vaadbtzszqdirjbptrnd`.
- Frontend: https://constellia-mentis-staging-oauth.vercel.app.
- Vercel project: `constellia-mentis-staging-oauth`,
  `prj_faapbQ8ihSXgdlhQT8gc0ULXSL2O`, team `charmaine-memory`.
- Project staging tidak terhubung Git; deployment dilakukan manual oleh pengguna.
  Label environment Vercel `production` berarti alias utama project staging ini.
  Project production `charmaine-oauth-web` tidak ditargetkan.
- Deployment yang diamati: `J96FL4KJFLJ1f94pKsvrACGQsRCy` pada 5 Desember,
  dari working tree frontend di atas baseline `dc347bf4ddab6850b0cc44c78af5d0d9e1b07f98`.
  Ini bukan deployment dari commit final laporan. Perubahan dependency/runner
  berikutnya hanya diverifikasi lokal/CI; tidak di-deploy ulang dalam penutupan ini.
- Bukti live adalah screenshot pengguna di percakapan: Vercel Ready, halaman
  login/consent, hasil callback dan terminal PASS. Tidak ada screenshot/token
  mentah dimasukkan Git. Tidak mengklaim network trace atau audit production.

Konfigurasi auth staging yang diamati: Site URL frontend di atas, authorization
path `/oauth/consent`, OAuth server aktif, dynamic registration nonaktif.
`tools/staging/auth-hosted.toml` mencatat target konfigurasi; bukan migration
atau perintah apply. `auth-fixture.toml` adalah konfigurasi loopback historis,
jangan push kembali tanpa sengaja. Signup tetap tertutup menurut baseline;
tidak ada perubahan signup yang diperintahkan dalam sesi browser.

Frontend memakai tiga public build variables: `NEXT_PUBLIC_DEPLOYMENT_ENV=staging`,
`NEXT_PUBLIC_SUPABASE_URL` exact staging, dan publishable key staging. Guard
menolak secret key, URL production/malformed pada mode staging, serta downgrade
mode pada canonical hostname/project ID. Guard bukan attestation platform atau
pemeriksaan bahwa key benar-benar milik project; live flow memberi bukti koneksi.
Tidak ada service-role/client secret dalam frontend. Next.js meng-inline public
variables saat build, sehingga build fixture dummy tidak boleh di-deploy prebuilt.

## Hasil dan batas klaim

| Pemeriksaan | Bukti | Kesimpulan |
| --- | --- | --- |
| Frontend hosted dan form login | Screenshot pada domain staging | UI tersedia, bukan bukti seluruh auth |
| Login/consent fixture | Nama app fixture, callback loopback, scope `email` | Alur browser fixture nyata diamati |
| Approve | Runner menerima matching state dan token endpoint sukses, bearer token nonempty | HOSTED VERIFIED, confidential fixture + HTTP Basic + PKCE S256 |
| Tolak dengan akun fixture kedua | Setelah pengguna menekan Tolak, halaman menyatakan authorization not granted/no token exchange | Penolakan diamati, matching state; runner lama menerima generic error callback, tidak mencatat exact `access_denied` |
| Cleanup manual | Pengguna menyatakan fixture manual sudah dibersihkan | USER-REPORTED; belum diperiksa ulang dengan inventory admin |
| Callback negatif dan secret handling | Unit tests offline | SIMULATED, bukan rerun serangan terhadap hosted server |
| Backend OAuth/MCP/RLS | Laporan baseline staging sebelumnya | Bukti hosted fixture historis; tidak diulang oleh browser probe ini |
| Client asli dan persona routing | Tidak dilakukan dalam probe browser | BLOCKED/NOT VERIFIED |

Kesalahan awal HTTP 400 disebabkan ketidakcocokan runner public tanpa secret
dengan fixture yang terdaftar confidential `client_secret_basic`. Setelah runner
memakai client secret melalui HTTP Basic bersama PKCE, hasil approve PASS.
Ini bukan bukti client public gagal atau perubahan persona/account password.

Runner membuang token dari memorinya, tidak menyimpan token ke file, tidak
memanggil MCP, tidak memeriksa signature/claims sendiri, dan tidak mengklaim
revocation server hanya karena token dibuang. Client ID bukan attestation surface.

## Runner dan pengujian ulang

Fixture manual client `784a15f7-c0bb-4959-b8b6-2483faa795f4` sudah dilaporkan
dihapus, bersama dua akun `constellia-browser-fixture@example.com` dan
`constellia-browser-deny-fixture@example.com`. Dua akun baseline staging A/B,
event/perception baseline serta konfigurasi hosted dipertahankan sesuai panduan.
Tidak ada bulk cleanup, penghapusan schema atau perubahan legacy.

Untuk pengujian berikutnya buat client **fixture staging confidential** sementara
dengan auth method `client_secret_basic` dan redirect URI exact
`http://127.0.0.1:55430/callback`. Masukkan ID fixture baru secara eksplisit:

```powershell
node tools/staging/manual-browser-fixture.mjs <staging-fixture-client-id>
```

Secret hanya dimasukkan di prompt terminal tersembunyi, bukan argument, env,
file, screenshot atau chat. Node tidak menjamin zeroization seluruh salinan
string di RAM; runner melepas referensi dan keluar setelah selesai. Clipboard
pengguna terpisah dari runner. Callback hanya bind ke loopback, state acak,
PKCE S256, single-use callback, timeout 10 menit, tanpa pencetakan token/code.
Redirect token HTTP ditolak. Token endpoint selalu exact Supabase staging.

Versi final menolak client ID kosong, mem-pause stdin setelah secret entry agar
proses selesai, dan membedakan exact `access_denied` dari error lain. Perbaikan
ini diuji offline setelah observasi manual; tidak diklaim sudah live-rerun.
Consent terdahulu bisa menyebabkan approve langsung; untuk test Tolak gunakan
akun fixture baru. Client fixture baru tidak perlu binding persona/MCP.
Cleanup setiap client/account tambahan secara eksplisit setelah tes.

## Regression, invariants dan rollback

Workflow `staging-frontend.yml` menjalankan lint, typecheck, unit tests dan build
dengan **dummy key**, tanpa deploy atau credential hosted. Migration checks
menjalankan PGlite, cleanup failure tests, legacy MCP dan auth. Integration CI
menjalankan Supabase/Postgres/OAuth disposable lokal. Hasil CI bukan bukti client
asli atau testing jaringan browser pada hosted deployment.

Hasil lokal pada penutupan: 12 tes frontend/runner; 7 suite migration dengan
48 steps; 71 tes MCP (67 legacy + 4 persona); 1 tes auth; 4 tes cleanup dan
3 guard integrasi lulus. Check/lint/format Deno, ESLint, TypeScript dan build
Next.js juga lulus. Audit npm melaporkan nol kerentanan setelah lockfile diperbaiki.
Integrasi container penuh dijalankan di GitHub Actions karena Docker tidak
tersedia lokal. Referensi run/commit final dilaporkan di chat; dokumen ini tidak
menganggap pemeriksaan lokal sebagai hasil CI yang belum selesai.

Tidak ada source migration/rollback, runtime `charmaine-mcp`, atau fixture schema
Step 2–6.5 diubah dari baseline. Regression suites memeriksa identity/shared
events/perceptions, FK/RLS/provenance/rollback dan legacy compatibility. Tidak
ada perbandingan isi production; klaim ketidakberubahan adalah source diff dan
tidak ada operasi production yang dilakukan dalam pekerjaan ini.

Next.js dan eslint-config-next diperbarui dari 16.2.4 ke 16.5.0; dependency
transitif diperbaiki dengan npm audit fix dalam rentang yang diizinkan. Playwright
yang sempat dipasang dihapus karena uji browser dilakukan manual. Versi final
dan deployment yang diuji manual tidak dianggap identik.

Tidak ada rollback DB baru karena tidak ada schema change. Jika frontend staging
perlu dihentikan, cabut client fixture dan hentikan hosting **project staging**;
pemulihan Site URL loopback harus disengaja dan memerlukan perubahan expected
origin smoke. Jangan menjalankan production workflow atau rollback schema untuk
membersihkan fixture. Rollout dan Step 8 tetap ditutup sampai enrollment asli,
verifikasi live tiap surface serta review terpisah selesai.
