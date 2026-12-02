This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

Pengujian Charmaine MCP: [unit test Deno](supabase/functions/charmaine-mcp/README.md)
dan [integrasi OAuth/RLS lokal dengan dua akun sintetis](tests/integration/README.md).

Step 2 multi-persona: [identity registry](docs/IDENTITY_REGISTRY.md) menambahkan
identitas Syzeline/Cryavelle secara terpisah. [Freeze legacy](docs/LEGACY_MEMORY_FREEZE.md)
tetap berlaku; migration ini belum diterapkan ke production.

Perubahan pada branch fitur menambahkan pembacaan memori, pembuatan memori
`draft`, dan promosi draft menjadi `canon`. Fitur tulis baru tersedia setelah
policy produksi di `supabase/migrations/` diterapkan dan Edge Function terkait
di-deploy; migration tidak diterapkan otomatis oleh deployment fungsi.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
Step 3 multi-persona: [shared events](docs/SHARED_EVENTS.md), penyimpanan fakta terpisah tanpa konversi legacy.
