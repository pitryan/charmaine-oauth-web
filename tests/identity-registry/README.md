# Multi-persona migration tests

Suite ini mengeksekusi file migration dan rollback Step 2–6.5 yang sebenarnya
menggunakan PostgreSQL dalam memori melalui PGlite **0.6.1**. Tidak diperlukan
Docker, Supabase CLI, akun, `.env`, URL database, atau kredensial production.
PGlite dipasang hanya sebagai dependency pengujian, bukan dependency aplikasi.

## Menjalankan

Gunakan Deno **2.9.8**. Dari root repository:

```sh
deno task --config tests/identity-registry/deno.json check
deno task --config tests/identity-registry/deno.json test
deno task --config tests/identity-registry/deno.json lint
deno task --config tests/identity-registry/deno.json fmt
```

Dependency dikunci dalam `deno.lock`. Resolusi/download dependency pertama
memerlukan jaringan. Saat test berjalan, akses jaringan, environment, tulis
file, dan subprocess ditolak. Akses baca diperlukan untuk SQL repository serta
file WASM/data PGlite di cache Deno; suite tidak membaca kredensial. Database
dibuat tanpa direktori penyimpanan dan ditutup setelah pengujian.

## Cakupan

- Migration menambahkan registry dengan dua seed yang diharapkan dan mengizinkan
  identitas berikutnya tanpa perubahan schema.
- Identifier/nama yang tidak valid, nilai null, dan identifier duplikat ditolak.
- Grant bawaan yang sengaja dibuat luas dicabut, termasuk `PUBLIC` dan
  `service_role` dengan `BYPASSRLS`. Role API tidak dapat membaca atau mengubah
  registry. RLS juga menolak pembacaan ketika grant `SELECT` diberikan sementara
  dalam pengujian.
- Apply ulang gagal tanpa menimpa label yang sudah diubah administrator.
- Rollback menolak foreign key dari tabel berikutnya. Setelah dependensi uji
  dihapus, rollback menghapus registry saja dan migration bisa diterapkan lagi.
- Snapshot penuh 12 row sintetis legacy, kolom/default, constraint, index,
  grant, RLS, policy, trigger, serta definisi/grant fungsi dibandingkan sebelum
  dan sesudah apply, kegagalan apply/rollback, rollback, dan reapply.

Schema legacy dan fixture dipakai ulang dari `tests/integration/`. Fungsi
`auth.uid()`/`auth.jwt()` dan user dalam suite ini adalah stub sintetis. Test
ini membuktikan perilaku SQL terhadap model lokal tersebut; bukan pemeriksaan
schema/data production, alur OAuth HTTP, PostgREST, atau deployment Supabase.
Suite MCP dan integrasi OAuth yang sudah ada tetap merupakan pemeriksaan
terpisah. Jumlah 106 memori historis tidak digunakan sebagai invariant.

TypeScript dan ESLint aplikasi Next.js mengecualikan folder ini. Jalankan
pemeriksaan Deno di atas secara terpisah; build/lint aplikasi tidak
menggantikannya.

Workflow `.github/workflows/identity-registry.yml` menjalankan empat pemeriksaan
di atas ketika migration, rollback, atau fixture terkait berubah. Workflow tidak
menerapkan migration ke database mana pun di luar proses test. Suite
shared_events menguji migration/rollback Step 3, validasi, akses, dependency
protection, serta snapshot legacy dan identitas.

## Persona perceptions — Step 4

Suite `persona_perceptions_test.ts` memakai migration dan rollback yang sama
dengan artefak review. Cakupannya meliputi:

- Dua persona memiliki interpretasi berbeda atas satu event, dengan satu row
  maksimum per pasangan event–persona, mencakup status draft maupun canon.
- FK event/identitas, nilai wajib, batas isi, status, serta atribusi yang tidak
  dapat diganti lewat update. Membaca event yang sama tidak mengubah pemilik
  persepsi.
- Status default draft dan keputusan canon yang independen dari event maupun
  persepsi persona lain.
- Snapshot row/kolom/grant/policy/index dan trigger asli legacy, registry, serta
  shared events tetap sama; fungsi yang sudah ada juga tetap sama. FK Step 4
  menambahkan internal integrity trigger pada dua tabel induk, tanpa perubahan
  data atau kontrak akses. Tidak ada dependensi baru pada legacy.
- Akses API/PUBLIC/service role ditolak, RLS tanpa policy, dan apply ulang gagal
  tanpa menimpa data.
- Rollback menolak tabel berisi data dan dependensi, serta berhasil setelah
  penghapusan data/dependensi yang disengaja. Rollback Step 2/3 juga terhalang
  FK perception. Reapply menghasilkan tabel kosong tanpa mengubah store
  sebelumnya.

Fixture `fixtures/persona_perceptions.sql` hanya untuk database lokal sekali
pakai. Contoh Electronic City SCBD, 29 November 2026, bersifat sintetis dan
belum diverifikasi, bukan seed production atau penyalinan legacy. Satu event
memiliki perception Syzeline dan Cryavelle yang berbeda, keduanya draft. Lihat
[`docs/PERSONA_PERCEPTIONS.md`](../../docs/PERSONA_PERCEPTIONS.md) untuk schema,
query contoh, batas grounding, rollback, dan hal yang sengaja ditunda.

Step 4 hanya mendukung grounding ke `shared_event_id`; konteks tambahan belum
didukung. Test membuktikan atribusi/integritas SQL, bukan kebenaran isi prosa,
provenance semantik, atau jaminan persona isolation di model/API yang belum ada.

Workflow yang sama juga menjalankan check/test/lint/fmt MCP legacy sebagai
regression gate ketika perubahan multi-persona memicu CI; tidak ada deployment.

## Caller identity dan visibility — Step 5

`persona_access_boundary_test.ts` mengeksekusi migration/rollback Step 5 dengan
fixture akses sintetis. Cakupan: mapping ChatGPT/Antigravity ke Syzeline dan
Gemini ke Cryavelle; input prompt/metadata tidak memilih persona; client tidak
dikenal ditolak; private perception dua arah; explicit share dan revoke; label
owner, reader, dan sumber event; isolasi issuer/account; integrity constraints;
penolakan role API; rollback data/config/dependency guard; serta snapshot utuh
legacy dan Step 2–4. Hanya incoming FK triggers baru yang dikecualikan dari
perbandingan metadata induk; tidak ada trigger/dependensi baru pada legacy.

Auth context disimulasikan sebagai administrator dalam database sekali pakai.
Tes ini **tidak** memverifikasi signature JWT atau integrasi gateway. Semua
helper masih tertutup untuk API roles; tidak ada production read/write path.
Kontrak dan batas integrasinya dijelaskan di
[`PERSONA_ACCESS_BOUNDARY.md`](../../docs/PERSONA_ACCESS_BOUNDARY.md).

## Runtime read-only — Step 6

`persona_runtime_reads_test.ts` menguji tiga RPC baru sebagai role
authenticated, tanpa hak akses tabel langsung. Snapshot seluruh store dan
definisi Step 2–5 harus identik; validasi klaim, private reads, explicit
sharing, revoke, isolasi akun, dan rollback RESTRICT diuji. Helper Step 5 tetap
tertutup untuk API. Auth dalam suite SQL ini masih disimulasikan. Tes signature
dan integrasi OAuth nyata terpisah dijelaskan di
[`PERSONA_RUNTIME_READS.md`](../../docs/PERSONA_RUNTIME_READS.md).

## Reina Kirana dan Antigravity — Step 6.5

`reina_antigravity_test.ts` memuat seluruh migration sampai Step 6.5 dan menguji
Reina terdaftar satu kali, Antigravity resolve ke Reina, default isolation,
explicit grant, account scope, penolakan state tak terduga, kegagalan atomik,
serta rollback dengan dependency. Snapshot hanya mengizinkan tambahan identity
Reina dan perubahan mapping Antigravity; data/metadata lainnya harus identik.
Tidak dibuat perception atau memory Reina, termasuk pada fixture ini.

Suite Step 5 dan Step 6 di atas adalah historical regression sebelum Reina;
mapping Antigravity → Syzeline sengaja dipertahankan hanya pada suite historis
tersebut. Current runtime diuji melalui Step 6.5 dan integrasi OAuth/HTTP penuh.
Lihat [REINA_ANTIGRAVITY.md](../../docs/REINA_ANTIGRAVITY.md).
