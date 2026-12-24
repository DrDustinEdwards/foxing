# CLAUDE.md - foxing

Foxing, a reading app and web platform, foxing.app: `apps/mobile` (Expo), `apps/web` (React Router 8 on Workers), `packages/*`. npm workspaces, Node 26.

## Rules for this repo

- **Books.** Foxing serves only books readers have the right to read: public domain classics, and DRM-free ebooks (Kindle files included) a reader uploads, which stay private to that reader. Foxing never strips DRM. Foxing Press books carry their writers' royalties and ISBNs. Classic EPUBs are fetched once into our R2, never deep-linked to Project Gutenberg (its Terms forbid it).
- **Features page.** A change that ships something a reader can do adds its line to `apps/web/app/lib/features.ts`; nothing is listed before it is live.
- **Production.** Deploy, release, tag or change a live database only when Dustin tells you to; otherwise a merge deploys. Back up and restore D1 only with d1-dump.

## Commands

- Install at the root; `npm run type-check`, `npm run lint`, `npm test` and `npm run format:check` there (`mcp/CLAUDE.md` for `mcp/`).
