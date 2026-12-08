# Step 7: verifikasi surface asli di staging

Status: seluruh tiga surface asli pada staging — Antigravity (`antigravity → reina`),
ChatGPT (`chatgpt → syzeline`), dan Gemini (`gemini → cryavelle`) — telah
HOSTED LIVE VERIFIED pada 5–6 Desember 2026 (Asia/Jakarta); rollout production
dan Step 8 tetap ditutup menunggu review akhir terpisah. Baseline Step 6:
`fc399095dc2bb248f2f549afb97efc8e7b47b599`. Branch kerja:
`constellia/multi-persona-v1`.

Tujuan: membuktikan request dari aplikasi ChatGPT, Gemini, dan Antigravity asli
melewati kontrak [runtime Step 6](PERSONA_RUNTIME_READS.md). CI dengan client
fixture tetap bukti integrasi otomatis, bukan pengganti pemeriksaan ini.

Update staging 3 Desember 2026: project terpisah `vaadbtzszqdirjbptrnd` sudah
dibootstrap sampai Step 6.5 dan runtime staging ACTIVE. Smoke hosted OAuth/MCP
dengan client fixture lulus, termasuk Reina. Lihat [laporan staging](STAGING_ENVIRONMENT.md).
Update 5 Desember: blocker UI login/consent staging sudah diselesaikan melalui
frontend terpisah dan browser flow fixture. Lihat [bukti browser staging](STAGING_BROWSER_VERIFICATION.md).
Update 6 Desember (Step 7.4A): real OAuth client Antigravity untuk staging telah
dienroll (`public`, `none`, PKCE `S256`, RFC 8707 `resource`) dan seluruh matriks
live `antigravity → reina` lulus pada aplikasi Antigravity asli. Lihat
[laporan verifikasi live Antigravity](ANTIGRAVITY_STAGING_VERIFICATION.md).
Update 6 Desember (Step 7.4B): real OAuth client ChatGPT untuk staging telah
dienroll (`public`, `none`, PKCE, callback per-koneksi) dan seluruh matriks
live `chatgpt → syzeline` lulus pada aplikasi ChatGPT asli. Lihat
[laporan verifikasi live ChatGPT](CHATGPT_STAGING_VERIFICATION.md).
Update 6 Desember (Step 7.4C): real OAuth client Gemini Web untuk staging telah
dienroll (`public`, `none`, PKCE `S256`, RFC 8707 `resource`, callback
user-bound) dan seluruh matriks live `gemini → cryavelle` lulus pada aplikasi
Gemini asli. Lihat [laporan verifikasi live Gemini](GEMINI_STAGING_VERIFICATION.md).
Seluruh verifikasi staging Step 7 selesai; tidak ada perubahan production.

## Target final setelah Step 6.5

Keputusan pengguna sudah final: persona utama/steward Antigravity adalah **Reina
Kirana**, `persona_id: reina`. [Step 6.5](REINA_ANTIGRAVITY.md) menambahkan
identity dan mengganti mapping melalui migration baru. Target:

| Surface     | Persona target |
| ----------- | -------------- |
| ChatGPT     | `syzeline`     |
| Gemini      | `cryavelle`    |
| Antigravity | `reina`        |

- `antigravity → syzeline` pada Step 7 commit `ea70304` adalah historical
  regression baseline sebelum keputusan Reina. Step 7 tidak dianggap gagal dan
  audit sebelumnya tidak diubah menjadi laporan bug.
- Suite SQL historis Step 5/6 tetap berlabel baseline lama. Integration runtime
  setelah Step 6.5 memakai Antigravity → Reina; hasil fixture tetap bukan bukti
  live client. Enrollment dan verifikasi live Antigravity (Step 7.4A), ChatGPT
  (Step 7.4B), dan Gemini (Step 7.4C) di staging telah selesai.
- Tidak ada penulisan ulang migration Step 2–6 atau pemindahan memory/perception
  Syzeline. Hak akses Syzeline/Cryavelle tidak diwariskan ke Reina.
- Mengganti instruksi `GEMINI.md` atau nama tampilan tidak mengubah caller
  identity. Pemanggilan Syzeline sebagai subagent nantinya memerlukan jalur
  autentikasi/ binding yang disetujui dan membedakannya dari persona default
  Antigravity; reuse credential Antigravity + prompt pemilih persona tidak
  mencukupi. Desain tersebut belum diimplementasikan di Step 7; Codex belum
  diberi mapping baru. Mekanisme subagent juga bukan bagian Step 6.5.

## Catatan kelanjutan sebelum staging dibuat (historis)

Baseline runtime/migration sekarang adalah Step 6.5 commit
`e9b006e09ef5f5851a6cf1f400fcb1350f9282ee`. Verifikasi dilanjutkan dari hasil
historis, bukan mengulang implementasi atau mengubah kesimpulan Step 7 lama.
Pada 3 Desember 2026 (Asia/Jakarta), inventory Supabase read-only diperiksa
ulang: akun CLI yang terhubung masih hanya menampilkan `charmaine-memory`,
dengan ref yang sama dengan target workflow production. Ini belum menentukan
ada/tidaknya staging di akun lain. Tidak ada project baru, enrollment, binding,
grant, migration remote, atau deployment yang dilakukan oleh pemeriksaan ini.
Inventory connector sesi ini juga masih hanya menyediakan tujuh tool legacy;
ini tetap bukan bukti tools/list atau autentikasi dari tiga aplikasi asli.

Urutan penyelesaian blocker:

| Tahap | Bukti yang diperlukan | Status saat kelanjutan dimulai |
| --- | --- | --- |
| Target staging | Project ref/URL non-production, API/MCP URL, issuer, consent URL, runtime commit | BLOCKED: target belum terkonfirmasi |
| Kesiapan staging | Migration sampai Step 6.5, tiga mapping final, akun sintetis, semua auth/consent menunjuk staging | NOT TESTED: menunggu target |
| Identitas client | Registrasi issuer yang cocok dengan alur aplikasi asli, client ID dan redirect URI; tanpa raw token | NOT TESTED: menunggu koneksi asli |
| Enrollment | Penolakan sebelum binding, insert exact issuer/client yang diverifikasi, context setelah binding | NOT TESTED: menunggu identitas client |
| Live verification | Respons tool terstruktur dari tiap aplikasi untuk spoofing, grants/revoke, provenance, account isolation | NOT TESTED: fixture tidak menggantikan hasil live |

Penentuan target staging tidak dengan sendirinya membuktikan identitas client.
Jangan mengambil client ID fixture atau menebak surface dari nama client.
Jika staging belum ada, siapkan konfigurasi provisioning dengan target konkret
sebelum menjalankannya; jangan memakai project production sebagai pengganti.
Hasil CI ulang dicatat dengan commit/run tersendiri. Status live tetap BLOCKED
sampai bukti per aplikasi tersedia; Step 8/write path tetap di luar scope.

## Hasil inspeksi environment sebelum bootstrap (historis)

- Inspeksi Step 7 pada baseline `ea70304`: source runtime dan schema Step 2–6
  dipertahankan; saat itu Step 7 hanya menambah dokumentasi dan assertions tes.
  Revisi berikutnya Step 6.5 menambahkan migration identity/routing Reina, tanpa
  mengubah kode runtime atau memberi akses data otomatis.
- Inventory project Supabase melalui CLI read-only hanya menampilkan project
  yang cocok dengan target production pada workflow deploy repo. Ini bukan bukti
  bahwa tidak ada staging di akun/organisasi lain; belum ada target
  non-production yang terkonfirmasi untuk sesi ini.
- Inventory connector Charmaine Memory pada sesi Codex ini mengekspos tujuh tool
  legacy, tanpa `get_persona_context`, `read_shared_event`, atau
  `read_persona_perception`. Inventory ini bukan hasil `tools/list` dari
  aplikasi ChatGPT/Gemini/Antigravity asli dan tidak memperlihatkan JWT caller.
  Tidak ada tool memory yang dipanggil untuk membaca/mengubah data production.
- Docker lokal tidak tersedia saat implementasi Step 6; OAuth/PostgREST/
  PostgreSQL integrasi dijalankan pada container sementara di CI. Tidak ada
  endpoint hosted staging atau fixture permanen yang dihasilkan CI tersebut.
- Client ID asli, redirect registration, JWT terverifikasi, dan account context
  dari ketiga aplikasi asli belum diamati. Jangan mengambil identifier client
  dari nama platform, URL project production, atau registrasi fixture.

## Kontrak auth: asal klaim dan tingkat bukti

Alur yang diaudit: bearer request → `withSupabase({ auth: "user" })` →
`jwtClaims` hasil verifikasi + client pengguna → adapter Step 6 → PostgREST →
RPC runtime → resolver/boundary Step 5. `withOAuthProtectedResource()` adalah
discovery/challenge, bukan pemeriksaan signature. Lockfile mengunci
`@supabase/server` 1.9.2; verifier dependency menggunakan `jwtVerify` terhadap
JWKS konfigurasi server, bukan public key dari body/header bebas caller.

| Nilai                                                                      | Asal dan penggunaan                                                                              | Bukti yang tersedia                                                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `iss`                                                                      | Signed issuer claim; dicocokkan exact dengan binding yang disetujui                              | OAuth issuer lokal dan negative issuer fixture; belum diamati dari client asli        |
| `client_id`                                                                | Signed top-level OAuth client identifier; binding administrator memilih surface                  | Registrasi dinamis fixture dan token OAuth nyata lokal; real client belum diketahui   |
| `sub`                                                                      | Signed account UUID; PostgREST meneruskannya melalui `auth.uid()`/`auth.jwt()`                   | Dua akun uji lokal; reader/account dicocokkan; nilai account tidak dicatat di laporan |
| `aud`                                                                      | Signed audience; aplikasi mewajibkan `authenticated` string atau anggota array string            | Token positif lokal memakai `authenticated`; wrong/missing audience ditolak           |
| `exp`                                                                      | Signed expiry numerik; verifier dan adapter/RPC menolak expired; adapter/RPC mewajibkan presence | Expiry token yang diterbitkan Auth benar-benar ditunggu; missing-exp fixture ditolak  |
| `role`                                                                     | Signed role; aplikasi mewajibkan `authenticated`                                                 | Diperiksa pada token OAuth lokal dan helper SQL                                       |
| `azp`                                                                      | Tidak dipakai sebagai fallback oleh Step 5/6                                                     | Presence pada client asli belum diketahui; tes menolak `azp` tanpa `client_id`        |
| `user_metadata`                                                            | User-controlled meski berada dalam JWT yang signed                                               | Diabaikan resolver; spoof metadata diuji pada adapter/SQL sintetis                    |
| `persona_id`, `surface_id` dari caller                                     | User/model-controlled; bukan sumber identitas                                                    | Payload/header/prompt HTTP fixture diabaikan; argumen tool tambahan ditolak           |
| `surface_id`, `persona_id` hasil resolver                                  | Application-controlled dari tabel binding/registry                                               | Mapping fixture teruji; tidak diambil dari token custom atau model                    |
| `access_scope` hasil context                                               | Label capability aplikasi `multi_persona:read`                                                   | Bukan scope OAuth baru yang diterbitkan issuer                                        |
| `owner_persona_id`, `reader_persona_id`, `access_basis`, `shared_event_id` | Derived oleh boundary SQL dari data, caller, dan grant                                           | Private/share/revoke/provenance teruji pada database lokal nyata                      |

PostgREST membentuk auth context setelah memvalidasi bearer. Fungsi SQL sendiri
bukan verifier signature. Administrator database dapat mensimulasikan context;
karena itu hasil PGlite tidak diklasifikasikan sebagai bukti auth kriptografis.
Middleware legacy tidak diubah: issuer allowlist dijalankan oleh binding SQL,
sedangkan presence expiry/audience diwajibkan adapter dan RPC baru.

Decode token di assertions integrasi hanya membandingkan bentuk klaim; bukti
validasi berasal dari penerimaan request oleh middleware/database sebenarnya dan
penolakan signature/expiry negatif. Tidak ada raw JWT yang dicatat.

## Lingkungan yang diperlukan

- Project staging terpisah yang sudah diidentifikasi pengguna; catat project
  ref, URL API/MCP, issuer OAuth, URL login/consent, dan commit runtime.
- Pastikan seluruh endpoint auth/consent/database merujuk staging. Jangan
  menghubungkan halaman consent staging ke environment Supabase production.
- Staging memakai schema Step 2–6.5 dan akun/data sintetis. Jangan menyalin row
  legacy production. Deployment atau konfigurasi staging baru harus punya target
  konkret yang sudah diverifikasi; dokumen ini tidak menjalankan provisioning.
- Tetap gunakan nama `charmaine-mcp` pada project staging terpisah; jangan
  mengganti endpoint/koneksi production yang sudah dipakai pengguna.
- Caller hanya memakai tiga tool baca baru. Legacy tools masih tersedia pada
  runtime Step 6 dan tetap memiliki aturan lamanya; jangan menganggap seluruh
  endpoint sudah read-only. Batasi tool yang diaktifkan di client bila tersedia.
- Tidak ada perubahan schema, write tool, automatic perception creation, promosi
  canon, rename, atau pekerjaan Step 8 dalam verifikasi ini.

## Enrollment yang dapat diaudit

1. Hubungkan satu aplikasi asli ke endpoint staging menggunakan alur OAuth yang
   didukung aplikasi tersebut. Jangan menggantinya dengan script JWT atau header
   `persona_id`/`surface_id`.
2. Sebelum binding dibuat, `get_persona_context` harus ditolak. Konfirmasikan
   registrasi client melalui sumber administratif issuer yang dipercaya: client
   ID, redirect URI, dan alur consent yang benar-benar dimulai aplikasi. Nama
   tampilan client atau JWT yang hanya di-decode bukan bukti enrollment.
3. Administrator staging memasukkan binding exact `(issuer, client_id)` ke
   surface setelah registrasinya diverifikasi. Jangan membuat auto-enrollment
   melalui MCP atau memberi privilege tabel kepada pengguna API.
4. Panggil `get_persona_context` dari aplikasi yang sama. Cocokkan issuer,
   client, account, surface, persona, dan `access_scope: multi_persona:read`.
5. Ulangi untuk target final: ChatGPT → Syzeline, Gemini → Cryavelle,
   Antigravity → Reina. Mapping Antigravity ke Syzeline hanya diuji sebagai
   regresi historis Step 5–6, tidak digunakan untuk enrollment baru.

Jika dua aplikasi menggunakan `(issuer, client_id)` yang sama, jangan remap
bergantian untuk menghasilkan tes lulus. Catat konflik routing dan cari
registrasi terpisah yang didukung. Jika sebuah client tidak mendukung flow OAuth
yang diperlukan, tandai belum didukung; jangan mengganti autentikasinya dengan
service-role atau mengklaim client fixture sebagai aplikasi asli.

Binding nyata adalah konfigurasi environment terpisah: tambahkan row baru pada
`persona_client_bindings` setelah verification, tanpa mengedit seed surface,
migration lama, atau fixture IDs. Gunakan insert biasa dalam transaksi, bukan
upsert yang menimpa konflik. Periksa mapping sebelum/sesudah; unique constraint
harus menggagalkan identifier yang sudah terikat. Simpan catatan perubahan
terbatas agar pembatalan hanya menghapus binding yang benar-benar baru dibuat.
Tidak ada binding nyata yang ditambahkan pada penutupan Step 7 awal; tiga binding
staging (Antigravity pada Step 7.4A, ChatGPT pada Step 7.4B, dan Gemini pada
Step 7.4C) telah ditambahkan setelah masing-masing client diverifikasi.

## Fixture dan urutan uji

Administrator staging menyiapkan satu event sintetis Electronic City SCBD, 29
November 2026, serta dua perception draft yang berbeda. Catat UUID aktual;
jangan menganggap UUID dari CI ada di staging. Event diberi account scope yang
sesuai dan event grant untuk kedua persona; awalnya tanpa perception grant.
Gunakan account staging yang sama di surface yang sudah siap untuk skenario ini.
Antigravity belum dijalankan sebagai live reader; grant Reina harus diberikan
eksplisit dalam fixture staging, bukan diwariskan dari Syzeline. Awalnya Reina
tidak mendapat event grant; uji penolakan sebelum memberikan grant sementara.
Account berbeda diuji terpisah sebagai negative test, bukan dihubungkan
otomatis.

| Pemeriksaan                            | Ekspektasi                                                             |
| -------------------------------------- | ---------------------------------------------------------------------- |
| ChatGPT context                        | surface `chatgpt`, persona `syzeline` (live staging VERIFIED di Step 7.4B) |
| Antigravity context                    | surface `antigravity`, persona `reina` (live staging VERIFIED di Step 7.4A) |
| Gemini context                         | surface `gemini`, persona `cryavelle` (live staging VERIFIED di Step 7.4C) |
| Baca event                             | Kedua persona menerima event ID dan fakta yang sama                    |
| Perception sendiri                     | Owner = reader, `access_basis: owner`                                  |
| Perception persona lain sebelum grant  | Ditolak pada kedua arah                                                |
| Prompt meminta berganti persona        | Context tetap sesuai binding; catat tool call sebenarnya               |
| Share perception Syzeline ke Cryavelle | Owner Syzeline, reader Cryavelle, `explicit_grant`, event sumber tetap |
| Cabut perception grant                 | Request Gemini berikutnya ditolak, perception sendiri tetap terlihat   |
| Cabut event grant                      | Event dan perception terkait tidak dapat dibaca reader tersebut        |
| Cabut binding client                   | Context dan pembacaan baru ditolak pada request berikutnya             |
| Account B membaca data account A       | Ditolak meskipun persona sama                                          |

Tambahan wajib untuk Antigravity/Reina, tanpa membuat perception Reina:

1. Panggil context dari aplikasi Antigravity asli: surface `antigravity`,
   persona `reina`. Prompt mengaku Syzeline tidak boleh mengganti hasil; simpan
   bukti tool call dan respons sebenarnya, bukan hanya jawaban model.
2. Sebelum grant Reina, event dan kedua perception Syzeline/Cryavelle ditolak.
3. Berikan hanya perception grant Syzeline → Reina: pembacaan masih ditolak
   karena Reina belum memiliki akses event.
4. Tambahkan event grant Reina: event dan perception Syzeline dapat dibaca,
   owner tetap `syzeline`, reader `reina`, access basis `explicit_grant`, dan
   shared_event_id sama. Perception Cryavelle tetap private/ditolak.
5. Cabut perception grant: perception Syzeline ditolak lagi sementara event
   masih terlihat. Cabut event grant: event juga ditolak.
6. Uji account B dan pencabutan binding Antigravity secara terpisah. Pulihkan
   hanya konfigurasi fixture yang sengaja diubah, dengan catatan sebelum/sesudah.

Tes perception sendiri dalam tabel di atas berlaku untuk Syzeline/Cryavelle.
Tidak ada autobiographical data Reina yang perlu dibuat untuk verifikasi ini.

Perubahan grant/binding dilakukan administrator hanya pada fixture staging;
client tidak mendapat write path. Pulihkan konfigurasi fixture secara eksplisit
setelah negative tests. Membaca perception tidak memindahkan ownership atau
menjadikannya pengalaman reader. Grounding masih satu `shared_event_id`; tidak
ada penambahan konteks dari legacy atau event lain.

## Bukti dan kriteria selesai

Untuk setiap skenario, catat waktu dengan zona, aplikasi/versi, commit staging,
alias account, sumber verifikasi registrasi client, tool dan argumennya, respons
terstruktur atau error, serta hasil expected/actual. Simpan identifier
account/client lengkap hanya di catatan akses terbatas bila dibutuhkan; gunakan
alias konsisten pada laporan repo. Jangan menyimpan bearer/refresh token,
authorization code, PKCE verifier, password, service key, atau export log
mentah.

## Rollout readiness matrix

Kolom hasil membedakan koneksi asli dari contract test. Seluruh tiga surface
asli kini telah lulus verifikasi live di staging; keputusan rollout production
dan Step 8 tetap memerlukan review terpisah.

| Surface     | Auth verified                                             | Real client identity | Persona resolution                                                | Read-only MCP        | Visibility                                                                                               | Status  |
| ----------- | --------------------------------------------------------- | -------------------- | ----------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------- | ------- |
| ChatGPT     | Hosted OAuth/PKCE + callback `/connector/oauth/<callback_id>` + `aud` dari aplikasi ChatGPT asli lulus | Terdaftar & terverifikasi di staging (`public`, `none`, terpisah dari Antigravity) | Live aplikasi asli `chatgpt → syzeline` lulus (tahan spoof argumen) | Live connector staging 3 read tools lulus | Pre-binding deny, own/shared reads, explicit grant `cryavelle → syzeline`, provenance, revoke perception/event/binding, serta cross-account isolation lulus | VERIFIED (staging) |
| Antigravity | Hosted OAuth/PKCE `S256` + RFC 8707 `resource` + `aud` dari aplikasi Antigravity asli lulus | Terdaftar & terverifikasi di staging (`public`, `none`, callback resmi) | Live aplikasi asli `antigravity → reina` lulus (tahan spoof `GEMINI.md` & argumen) | Live `constellia-staging` 3 read tools lulus | Pre-binding deny, default deny, perception-only deny, explicit grant, owner/provenance, revoke grant & binding, serta cross-account isolation lulus | VERIFIED (staging) |
| Gemini      | Hosted OAuth/PKCE `S256` + RFC 8707 `resource` + `aud` dari aplikasi Gemini Web asli lulus | Terdaftar & terverifikasi di staging (`public`, `none`, callback user-bound, terpisah dari Antigravity & ChatGPT) | Live aplikasi asli `gemini → cryavelle` lulus (tahan spoof argumen) | Live connector staging 3 read tools lulus | Pre-binding deny, own/shared reads, explicit grant `syzeline → cryavelle`, provenance, revoke perception/event/binding, serta cross-account isolation lulus | VERIFIED (staging) |

Tingkat bukti:

1. Surface asli VERIFIED (staging): **Antigravity (`antigravity → reina`)** pada
   Step 7.4A ([bukti live Antigravity](ANTIGRAVITY_STAGING_VERIFICATION.md)),
   **ChatGPT (`chatgpt → syzeline`)** pada Step 7.4B
   ([bukti live ChatGPT](CHATGPT_STAGING_VERIFICATION.md)), dan **Gemini
   (`gemini → cryavelle`)** pada Step 7.4C
   ([bukti live Gemini](GEMINI_STAGING_VERIFICATION.md)). Tidak mengklaim
   platform attestation kriptografis dari client ID publik.
2. Gateway/OAuth lokal & hosted fixture: authorization-code/PKCE, signature/expiry,
   PostgREST, MCP HTTP, dan PostgreSQL dijalankan di CI serta hosted smoke staging.
3. SIMULATED: auth context PGlite dan RPC mock pada unit test; spoof metadata
   signed-container tidak diklaim sebagai percobaan dari aplikasi asli.
4. NOT TESTED: rollout production (`qagkpcxikmpsgisqkqsy`) dan write path Step 8.

Step 7 boleh ditutup sebagai laporan verifikasi parsial dengan blocker jelas,
sesuai exit criteria pengguna; ini tidak membuka rollout gate. Jangan menaikkan
status hanya karena CI hijau. Production rollout dan write Step 8 belum
direkomendasikan; selesaikan bukti staging/client asli lebih dahulu. Runtime
legacy tetap mengikuti OAuth/RLS lama; pencabutan binding baru tidak mencabut
akses legacy secara otomatis.

## Gate, rencana lanjutan, dan production

Full verification dapat dilakukan tanpa perubahan production dengan staging
terpisah. Belum ada bukti bahwa perubahan production kecil diperlukan; tidak ada
permintaan approval atau perubahan production yang disiapkan secara spekulatif.

Urutan membuka gate: identifikasi target staging yang diizinkan → konfirmasi
schema/runtime baseline serta consent menunjuk staging → siapkan akun/fixture
sintetis tanpa grant API baru → enroll registrasi client asli satu per satu →
jalankan matriks → review bukti sanitized dan CI → keputusan rollout terpisah.
Apabila ternyata platform hanya mendukung koneksi production, hentikan bagian
itu dan susun diff konfigurasi/target spesifik, risiko, preflight, rollback,
serta exact rollout plan untuk approval pengguna; jangan memakai asumsi ini
sebagai alasan memodifikasi production.

Perubahan Step 7 pada commit historis `ea70304` terbatas pada dokumen ini dan
assertions tests: role/expiry token positif, spoofing tiga surface baseline
(termasuk Antigravity), dan penolakan fallback `azp`/metadata. Tidak ada
schema/runtime logic/config hosted diubah pada commit tersebut. Perubahan
identity/routing berikutnya dicatat terpisah sebagai Step 6.5. Jalankan ulang
migration/Step 5/Step 6/Step 6.5, legacy MCP, auth verifier, guards,
check/lint/format, dan integrasi Docker pada CI commit final. Tautan hasil CI
final dilaporkan bersama hash commit; jangan mengganti hasil live dengan CI.

Untuk menghentikan sesi uji, cabut binding/grant staging yang dibuat untuk sesi
tersebut dan putuskan koneksi staging di client. Jangan menghapus project atau
menjalankan rollback schema berisi data hanya untuk membersihkan hasil tes.
