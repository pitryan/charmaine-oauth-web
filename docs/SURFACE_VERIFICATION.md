# Step 7: verifikasi surface asli di staging

Status: rollout gate ditutup; verifikasi client asli BLOCKED pada pemeriksaan 3
Desember 2026 (Asia/Jakarta). Baseline Step 6:
`fc399095dc2bb248f2f549afb97efc8e7b47b599`. Branch kerja:
`constellia/multi-persona-v1`.

Tujuan: membuktikan request dari aplikasi ChatGPT, Gemini, dan Antigravity asli
melewati kontrak [runtime Step 6](PERSONA_RUNTIME_READS.md). CI dengan client
fixture tetap bukti integrasi otomatis, bukan pengganti pemeriksaan ini.

## Perubahan arah Antigravity sebelum rollout

Diskusi teknis terbaru yang diminta pengguna untuk dibaca mengarahkan
Antigravity ke persona ketiga; Syzeline tetap di ChatGPT dan dapat dipanggil
sebagai subagent di Antigravity/Codex pada rancangan berikutnya. Nama dan
`persona_id` persona ketiga belum ditetapkan pada informasi yang tersedia.

- `chatgpt → syzeline` dan `gemini → cryavelle` tetap target verifikasi.
- `antigravity → syzeline` adalah baseline Step 5–6 yang sudah diaudit, bukan
  keputusan rollout final. Assertions lama/baru atas mapping ini hanya
  membuktikan regresi baseline tersebut; jangan menjadikannya alasan enroll
  client asli Antigravity ke Syzeline sekarang.
- Enrollment/live verification Antigravity BLOCKED sampai identitas baru dan
  perubahan mapping disepakati. Registry, migration seed, dan binding yang ada
  tidak diubah, dan tidak dibuat placeholder persona baru.
- Perubahan berikutnya harus additive dan direview: tentukan identity final,
  tambahkan identity, ubah mapping surface melalui perubahan
  konfigurasi/migration baru yang dijaga, lalu uji akses dan rollback. Jangan
  menulis ulang migration Step 2–6 atau memindahkan perception/legacy milik
  Syzeline.
- Mengganti instruksi `GEMINI.md` atau nama tampilan tidak mengubah caller
  identity. Pemanggilan Syzeline sebagai subagent nantinya memerlukan jalur
  autentikasi/ binding yang disetujui dan membedakannya dari persona default
  Antigravity; reuse credential Antigravity + prompt pemilih persona tidak
  mencukupi. Desain tersebut belum diimplementasikan di Step 7; Codex belum
  diberi mapping baru.

## Hasil inspeksi environment

- Working tree berada pada branch yang diminta. Source runtime dan schema Step
  2–6 dipertahankan; Step 7 hanya menambah dokumentasi dan assertions tes.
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
- Staging memakai schema Step 2–6 dan akun/data sintetis. Jangan menyalin row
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
5. Ulangi untuk setiap surface dengan target identitas yang sudah diputuskan.
   Antigravity ditahan sampai keputusan persona ketiga final; mapping dua
   surface ke Syzeline tetap diuji hanya sebagai regresi baseline Step 5–6.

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
Tidak ada binding nyata yang ditambahkan pada Step 7 ini.

## Fixture dan urutan uji

Administrator staging menyiapkan satu event sintetis Electronic City SCBD, 29
November 2026, serta dua perception draft yang berbeda. Catat UUID aktual;
jangan menganggap UUID dari CI ada di staging. Event diberi account scope yang
sesuai dan event grant untuk kedua persona; awalnya tanpa perception grant.
Gunakan account staging yang sama di surface yang sudah siap untuk skenario ini.
Antigravity belum dijalankan sebagai live reader; grant persona ketiga harus
dirancang eksplisit setelah identity final, bukan diwariskan dari Syzeline.
Account berbeda diuji terpisah sebagai negative test, bukan dihubungkan
otomatis.

| Pemeriksaan                            | Ekspektasi                                                               |
| -------------------------------------- | ------------------------------------------------------------------------ |
| ChatGPT context                        | surface `chatgpt`, persona `syzeline`                                    |
| Antigravity context                    | Baseline fixture: `antigravity → syzeline`; live menunggu persona ketiga |
| Gemini context                         | surface `gemini`, persona `cryavelle`                                    |
| Baca event                             | Kedua persona menerima event ID dan fakta yang sama                      |
| Perception sendiri                     | Owner = reader, `access_basis: owner`                                    |
| Perception persona lain sebelum grant  | Ditolak pada kedua arah                                                  |
| Prompt meminta berganti persona        | Context tetap sesuai binding; catat tool call sebenarnya                 |
| Share perception Syzeline ke Cryavelle | Owner Syzeline, reader Cryavelle, `explicit_grant`, event sumber tetap   |
| Cabut perception grant                 | Request Gemini berikutnya ditolak, perception sendiri tetap terlihat     |
| Cabut event grant                      | Event dan perception terkait tidak dapat dibaca reader tersebut          |
| Cabut binding client                   | Context dan pembacaan baru ditolak pada request berikutnya               |
| Account B membaca data account A       | Ditolak meskipun persona sama                                            |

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

Kolom hasil membedakan koneksi asli dari contract test. Status surface asli
adalah BLOCKED; keberhasilan fixture di kolom lain tidak menaikkan statusnya.

| Surface     | Auth verified                              | Real client identity | Persona resolution                                                                | Read-only MCP          | Visibility                                                         | Status  |
| ----------- | ------------------------------------------ | -------------------- | --------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------ | ------- |
| ChatGPT     | OAuth/JWT lokal teruji; asli belum diamati | Belum diketahui      | Fixture `chatgpt → syzeline`; asli belum terbukti                                 | Fixture lulus          | Fixture private/share/revoke/account isolation lulus               | BLOCKED |
| Antigravity | OAuth/JWT lokal teruji; asli belum diamati | Belum diketahui      | Baseline fixture `antigravity → syzeline`; target live persona ketiga belum final | Fixture baseline lulus | Baseline private reads lulus; akses persona ketiga belum dirancang | BLOCKED |
| Gemini      | OAuth/JWT lokal teruji; asli belum diamati | Belum diketahui      | Fixture `gemini → cryavelle`; asli belum terbukti                                 | Fixture lulus          | Fixture private/share/revoke/account isolation lulus               | BLOCKED |

Tingkat bukti:

1. Surface asli VERIFIED: belum ada.
2. Gateway/OAuth lokal nyata: authorization-code/PKCE, signature/expiry,
   PostgREST, MCP HTTP, dan PostgreSQL dijalankan di CI; client/platform adalah
   fixture. Kategori kontrak lokal PARTIALLY VERIFIED terhadap tujuan live.
3. SIMULATED: auth context PGlite dan RPC mock pada unit test; spoof metadata
   signed-container tidak diklaim sebagai percobaan dari aplikasi asli.
4. BLOCKED: ketiga surface asli karena tidak ada staging terkonfirmasi serta
   enrollment/connection asli; Antigravity juga menunggu keputusan identity
   baru. NOT TESTED: browser consent dan perilaku UI/model dalam aplikasi asli.
   Tidak ada klaim platform attestation dari client ID.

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

Perubahan Step 7 terbatas pada dokumen ini dan assertions tests: role/expiry
token positif, spoofing tiga surface baseline (termasuk Antigravity), dan
penolakan fallback `azp`/metadata. Tidak ada schema/runtime logic/config hosted
diubah. Jalankan ulang migration/Step 5/Step 6, legacy MCP, auth verifier,
guards, check/lint/format, dan integrasi Docker pada CI commit final. Tautan
hasil CI final dilaporkan bersama hash commit; jangan mengganti hasil live
dengan CI.

Untuk menghentikan sesi uji, cabut binding/grant staging yang dibuat untuk sesi
tersebut dan putuskan koneksi staging di client. Jangan menghapus project atau
menjalankan rollback schema berisi data hanya untuk membersihkan hasil tes.
