<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Constellia multi-persona safety

The existing `charmaine_memories` system is frozen as legacy Syzeline/Charmaine memory while multi-persona work is developed on `constellia/multi-persona-v1`.

Do not bulk-migrate, rename, reinterpret, delete, or rewrite legacy memory rows. Do not treat `perspective: charmaine` as Cryavelle or shared memory. Multi-persona changes must be additive until a reviewed migration plan explicitly authorizes legacy conversion.

See `docs/LEGACY_MEMORY_FREEZE.md` before changing memory schema, MCP semantics, identity routing, or migration logic.
