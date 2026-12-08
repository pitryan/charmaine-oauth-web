# Staging bootstrap — 3 Desember 2026 (Asia/Jakarta)

## Update Step 7.4C Gemini live — 6 Desember 2026

Satu real OAuth client publik Gemini Web khusus staging (terpisah dari
Antigravity dan ChatGPT, callback user-bound) telah didaftarkan dan diikat ke
`gemini` (`cryavelle`) setelah pre-binding denial terbukti. Seluruh matriks live
`gemini → cryavelle` lulus pada aplikasi Gemini Web asli dengan mempertahankan
binding, sesi, dan consent Antigravity (`reina`) serta ChatGPT (`syzeline`).
Sesi/consent uji tambahan milik `<account_b>` dan sesi lama Gemini telah
dibersihkan dengan mempertahankan ketiga binding yang disetujui serta baseline
fixture. Lihat [laporan Step 7.4C](GEMINI_STAGING_VERIFICATION.md). Rollout
production dan Step 8 tetap tertutup menunggu review akhir.

## Update Step 7.4B ChatGPT live — 6 Desember 2026

Satu real OAuth client publik ChatGPT khusus staging (terpisah dari Antigravity,
callback per-koneksi) telah didaftarkan dan diikat ke `chatgpt` (`syzeline`)
setelah pre-binding denial terbukti. Seluruh matriks live `chatgpt → syzeline`
lulus pada aplikasi ChatGPT asli dengan mempertahankan binding, sesi, dan
consent Antigravity (`reina`). Sesi/consent uji tambahan milik `<account_b>` dan
sesi lama ChatGPT telah dibersihkan dengan mempertahankan kedua binding yang
disetujui serta baseline fixture. Lihat
[laporan Step 7.4B](CHATGPT_STAGING_VERIFICATION.md). Enrollment Gemini,
rollout production, serta Step 8 tetap tertutup.

## Update Step 7.4A Antigravity live — 6 Desember 2026

Inventory admin staging telah memverifikasi penghapusan client dan dua akun
fixture browser terdahulu serta keutuhan baseline A/B dan event/perception.
Satu real OAuth client publik Antigravity khusus staging telah didaftarkan dan
diikat ke `antigravity` (`reina`) setelah pre-binding denial terbukti. Seluruh
matriks live Reina dari aplikasi Antigravity asli lulus; semua temporary grant
dan sesi uji tambahan telah dibersihkan dengan mempertahankan satu binding
Antigravity yang disetujui serta baseline fixture. Lihat
[laporan Step 7.4A](ANTIGRAVITY_STAGING_VERIFICATION.md). Enrollment ChatGPT dan
Gemini, rollout production, serta Step 8 tetap tertutup. Bagian di bawah merekam
state historis sebelum enrollment Antigravity (pernyataan nol binding/client
aktif pada bagian historis merujuk waktu penutupan tahap tersebut).

## Update browser hosted — 5 Desember 2026

Frontend staging terpisah sudah tersedia dan Site URL telah diarahkan ke
`https://constellia-mentis-staging-oauth.vercel.app`. Approve dengan confidential
client fixture + HTTP Basic/PKCE berhasil; Tolak kembali tanpa token exchange.
Cleanup fixture manual dilaporkan selesai oleh pengguna, belum di-inventory ulang.
Lihat [bukti, batas klaim, runner dan CI](STAGING_BROWSER_VERIFICATION.md).
Real client enrollment dan Step 8 tetap tertutup. Bagian di bawah merekam
bootstrap/rerun **sebelum** frontend hosted: pernyataan loopback, browser NOT TESTED
dan blocker hosting di bagian historis itu sudah digantikan oleh update ini.

## Reverification 5 Desember 2026

Project staging tetap `vaadbtzszqdirjbptrnd`, berbeda dari production
`qagkpcxikmpsgisqkqsy`. Tidak ada migration ulang, squash, deploy ulang,
perubahan OAuth/config hosted, atau akses data production dalam rerun ini.
Migration historis tetap apa adanya; 913 entri katalog masih cocok.

Runner kini menerima `--ephemeral` untuk rerun yang menggunakan UUID baru dan
menghapus hanya fixture/account/client/binding invokasi tersebut, termasuk pada
sukses. Mode default tetap mempertahankan fixture dan menolak replay.
Cleanup memakai perbaikan P2: setiap tindakan dicoba, kegagalan dikumpulkan,
PASS hanya setelah cleanup berhasil. Jangan menjalankan dua runner bersamaan
karena file SQL scratch dipakai bergantian dalam satu proses.

Hasil bukti dipisahkan:

- **HOSTED VERIFIED (fixture):** alur OAuth/PKCE staging → MCP → PostgREST;
  mapping tiga persona, spoofing, own/private/cross-persona reads, explicit
  share, revoke, provenance dan account isolation. Enam percobaan POST/PATCH/
  DELETE terhadap shared_events/persona_perceptions milik fixture invokasi
  ditolak 403 memakai token user OAuth, bukan service-role. Service-role hanya
  dipakai sebagai administrator akun/client fixture.
- **LOCAL VERIFIED:** regression MCP/auth dan integrasi OAuth/database pada
  container disposable CI; bukan bukti aplikasi asli terhubung.
- **SIMULATED:** PGlite dengan auth context sintetis untuk migration/guard,
  serta injeksi kegagalan SQL/Auth pada tes cleanup offline.
- **NOT TESTED:** login/consent browser hosted dan client asli ketiga surface.
  Tidak ada real client enrollment atau Step 8.

Hash snapshot event/perception sebelum/sesudah sama. State akhir: satu event,
dua perception draft, dua akun sintetis lama; nol legacy rows, binding, share,
atau client OAuth aktif. Fixture sementara dan akun tambahannya sudah dihapus.
Tidak ada raw credential dicetak atau ditulis ke repo.

Blocker manual berikutnya: tentukan URL hosting non-production untuk aplikasi
login/consent staging. Halaman itu harus memakai project staging ini, lalu
Site URL/authorization path staging perlu disesuaikan dan browser flow diuji
sebelum enrollment. Jangan mengganti Site URL dengan halaman production.
Backend siap; staging belum siap untuk enrollment client asli secara penuh.

Backend staging dan smoke OAuth fixture sudah lulus. Client asli belum diuji
atau didaftarkan. Staging bukan arsip/memory kedua: seluruh data sintetis untuk
validasi teknis. Step 8 dan write path multi-persona tetap ditutup.

## Target dan batas production

- Nama: `constellia-mentis-staging`.
- Project ref: `vaadbtzszqdirjbptrnd`; region `ap-southeast-1`.
- API: `https://vaadbtzszqdirjbptrnd.supabase.co`.
- MCP: `https://vaadbtzszqdirjbptrnd.supabase.co/functions/v1/charmaine-mcp`.
- Issuer: `https://vaadbtzszqdirjbptrnd.supabase.co/auth/v1`.
- Production yang dikecualikan: `qagkpcxikmpsgisqkqsy` (`charmaine-memory`).
- Runtime source baseline: `642d244c57fb1affb45bf1ef014d156cda0dff4a`, sama
  dengan runtime Step 6.5. Tidak ada file runtime/migration historis diubah.

Preflight inventory memastikan nama/ref staging, status ACTIVE_HEALTHY, dan
`public` berisi nol tabel. Runner menolak ref lain dan branch lain, tidak memakai
project link, serta selalu mengirim `--remote=vaadbtzszqdirjbptrnd`. Config kerja
berada di `tools/staging/.work/`, terpisah dari config/deploy production.
CLI menyebut primary branch sebuah project sebagai `production`; label itu juga
muncul pada project staging baru. Identitas target adalah ref/nama di atas,
bukan label branch generik CLI.

Tidak ada perintah SQL, deployment, config push, key retrieval, client binding,
atau memory mutation yang ditargetkan ke production. Inventory daftar project
read-only adalah satu-satunya pembacaan yang juga mencakup metadata production.
Tidak ada dump/perbandingan isi production, sehingga laporan ini menyatakan
operasi yang dilakukan, bukan audit eksternal seluruh aktivitas production.

## Bootstrap schema

`tools/staging/baseline.sql` membuat tabel legacy **kosong sintetis** dengan
policy owner/OAuth read. Ini bukan dump atau bukti schema production identik.
Semantics/CRUD legacy berikutnya memakai migration repository sebenarnya.

Urutan yang diterapkan:

1. `20261123000000_charmaine_memory_owner_writes.sql`
2. `20261123010000_charmaine_memory_correction_delete.sql`
3. `20261124000000_charmaine_memory_semantics.sql`
4. `20261202000000_persona_identities.sql`
5. `20261202010000_shared_events.sql`
6. `20261202020000_persona_perceptions.sql`
7. `20261202030000_persona_access_boundary.sql`
8. `20261202040000_persona_runtime_reads.sql`
9. `20261203000000_reina_antigravity.sql`

Builder menggabungkan envelope BEGIN/COMMIT menjadi satu transaksi atomik,
tanpa mengedit file migration asli. Guard menolak database public yang tidak
kosong maupun replay. Ledger tertutup `constellia_staging.manifest` menyimpan
SHA-256 source dengan newline LF, termasuk baseline. Tidak ada grant API baru.

Bootstrap memakai Management SQL lewat CLI yang sudah login, bukan `db push`.
Ledger ini **bukan** tabel history migration CLI. Jangan menjalankan `db push`
pada staging ini tanpa terlebih dahulu merekonsiliasi history melalui rencana
yang direview; migration tidak boleh diterapkan ulang secara tidak sengaja.

Perbandingan 913 entri katalog staging dengan bootstrap repo di PGlite lulus:
kolom/default/nullability, constraints, indexes, policies, function definitions,
triggers, RLS, table/column/function privileges, dan source hashes. Representasi
NOT NULL antar versi PostgreSQL dinormalisasi melalui `attnotnull`; metadata
owner/OID/timestamp bukan bagian perbandingan ini.

Mapping aktual:

| Surface | Persona |
| --- | --- |
| chatgpt | syzeline |
| gemini | cryavelle |
| antigravity | reina |

## Runtime dan OAuth fixture

`charmaine-mcp` staging version 1 berstatus ACTIVE. Bundle hash yang dilaporkan
platform: `327780902765e9ac349c302c691bef86a29719145729d97af1d7227de68aad29`.
Gateway `verify_jwt=false` sama dengan pola runtime yang telah diaudit;
middleware `withSupabase({auth:"user"})` tetap memverifikasi bearer. Smoke
anonymous menghasilkan 401. Tiga tool multi-persona read-only tersedia;
legacy tools tetap kompatibel, termasuk write legacy. **Seluruh endpoint tidak
diklaim read-only**. Tidak ada write tool multi-persona baru.

Config auth staging yang diubah terbatas pada lima field:

- Site URL `http://127.0.0.1:55430` (fixture, bukan UI hosted).
- Public signup disabled.
- OAuth server enabled.
- Authorization path `/oauth/consent`.
- Dynamic client registration disabled.

Smoke memakai akun sintetis A/B dan client public OAuth sementara berlabel
STAGING FIXTURE ONLY, bukan client aplikasi asli. Login/consent API, PKCE S256,
token exchange, middleware MCP dan PostgREST menggunakan layanan staging nyata.
Tidak ada JWT sintetis untuk positive HTTP tests. Browser/UI consent tidak diuji.

API keys staging diambil lewat CLI ke memori subprocess. Password akun acak,
token, authorization code dan PKCE verifier tidak dicetak atau disimpan ke file.
File `.work/` diabaikan Git dan hanya berisi SQL/config/source tanpa secret.
Auth signup tetap tertutup; tidak ada key/secrets production diambil atau diubah.

## Fixture dan hasil smoke

- Event `64000000-0000-4000-8000-000000000001`: Electronic City SCBD,
  29 November 2026, teks jelas berlabel STAGING TEST, status draft.
- Perception Syzeline `65000000-0000-4000-8000-000000000001` dan Cryavelle
  `65000000-0000-4000-8000-000000000002`, keduanya draft dan berbeda.
- Tidak ada perception Reina. `charmaine_memories` tetap kosong.
- Dua akun sintetis tersisa; password tidak dipersist. Untuk penggunaan ulang
  nanti diperlukan prosedur account recovery/reset staging yang disengaja.
- Event hanya diberi audience Syzeline/Cryavelle dalam scope account A.
  Grant Reina dan perception share sudah dicabut. Tidak ada perception grant
  atau client binding tersisa.
- Semua client OAuth sementara dihapus lewat Auth Admin API. Auth menyimpan
  record soft-delete; bukan client aktif. Tidak menghapus history internal Auth.

Lulus pada hosted staging:

1. Schema, mapping, RLS dan privileges sesuai repo.
2. OAuth fixture sebelum binding ditolak oleh context tool.
3. Tiga mapping final melalui bearer OAuth nyata dan MCP HTTP.
4. Header spoofing tidak mengganti persona; argumen persona/prompt tambahan
   ditolak, context sesudahnya tetap Reina. Payload JSON-RPC di luar kontrak
   juga teramati ditolak HTTP 400 saat pengembangan assertion.
5. Syzeline/Cryavelle membaca event sama dan perception sendiri; cross-read
   private ditolak di kedua arah. Reina awalnya tidak punya akses.
6. Perception grant tanpa event grant ditolak. Setelah event grant, reader
   Reina menerima owner Syzeline, explicit_grant dan shared_event_id yang benar.
   Perception Cryavelle tetap private.
7. Account B ditolak membaca event/perception account A meskipun persona sama.
8. Revoke perception/event/binding efektif pada request berikutnya.
9. Direct SELECT tabel multi-persona melalui authenticated REST ditolak 403.
10. Snapshot event/perception sebelum/sesudah identik; legacy tetap kosong.

## Reproduksi dan cleanup

Gunakan Deno 2.9.8 dan Supabase CLI 3.1.0 yang sudah login. Runner bootstrap
dan deploy tersedia di `tools/staging/run.ps1`; parameter ProjectRef wajib
exact staging ref. Bootstrap sudah dijalankan dan akan menolak replay.

```powershell
# Read-only catalog verification; config supplies the existing PGlite lockfile.
deno run --config tests/identity-registry/deno.json --allow-read --allow-run=supabase --deny-net --deny-env --deny-write tests/identity-registry/staging_catalog.ts vaadbtzszqdirjbptrnd
```

`tools/staging/smoke.ts` hanya untuk hosted staging dan tidak dipanggil CI.
Ia menolak jika fixture event sudah ada, agar tidak menimpa state sesi terdahulu.
Jangan menghapus fixture/data hanya agar rerun lolos; tinjau cleanup/resume secara
eksplisit. Pada kegagalan, runner membersihkan hanya resource yang dibuat oleh
invokasi itu; pada sukses, draft fixture/account dipertahankan dan client/binding
tes dicabut. Tidak ada rollback schema atau destructive reset otomatis.

CI menguji builder/atomicity/guard secara offline serta seluruh regresi lama.
CI tidak memiliki credential staging dan tidak menjalankan deploy/hosted smoke.

## Blocker berikutnya

Backend staging siap untuk persiapan verifikasi client asli, tetapi **belum siap
untuk langsung menghubungkan aplikasi asli**: login/consent hosted khusus staging
belum tersedia; Site URL masih loopback fixture. Tentukan/deploy UI staging,
verifikasi seluruh auth/consent mengarah staging, lalu review redirect/client
registration aplikasi satu per satu. Jangan memakai halaman consent production.
Real client identity, enrollment dan live surface verification tetap BLOCKED.
Tidak ada real client enrollment, Step 8, write path atau subagent invocation
yang dilakukan dalam tahap ini.
