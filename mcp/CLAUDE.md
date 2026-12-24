# CLAUDE.md - mcp/ (Foxing Admin)

The repo's CLAUDE.md governs this folder too.

## What this is

Foxing Admin: the admin MCP server for foxing.app, its own Cloudflare Worker `foxing-admin-mcp`, a
wrapper over `/api/v1/admin`. Own package.json and npm lockfile (no workspace dependency).

## Security floor

Each guard has a test marked PLANT; a guard is trusted only after its plant was seen red. The door (`src/index.ts`) is site-runtime's `adminMcpWorker`, and its guards' PLANT tests live in the site-runtime repository (`test/admin-mcp.test.mjs` there).

## Commands (in mcp/)

- `npm ci`, `cp wrangler.jsonc.example wrangler.jsonc`, then `npm run typecheck`, `npm test`, `npm run build` (dry run)
- `npm run check:conformance`: the official MCP suite against `.conformance.json`'s baseline (CI's `conformance` job)
- A merge to main deploys it (`deploy` in .github/workflows/ci-mcp.yml, devkit's worker-deploy.yml, on while CF_DEPLOY is `true`). Never deploy from a session.
