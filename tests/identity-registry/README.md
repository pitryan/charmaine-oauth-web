# Identity registry migration tests

Suite ini mengeksekusi file migration dan rollback Step 2 yang sebenarnya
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
