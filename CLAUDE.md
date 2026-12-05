# CLAUDE.md - foxing

Foxing, a reading app and web platform, foxing.app: `apps/mobile` (Expo), `apps/web` (React Router 8 on Workers), `packages/*`. npm workspaces, Node 26.

## Rules for this repo

- **Affiliate links.** Carry `rel="sponsored noopener noreferrer"`; Bookshop.org always before Amazon.
- **Books.** Foxing serves only books readers have the right to read: public domain classics, and DRM-free ebooks (Kindle files included) a reader uploads, which stay private to that reader. Foxing never strips DRM. Foxing Press books carry their writers' royalties and ISBNs. Classic EPUBs are fetched once into our R2, never deep-linked to Project Gutenberg (its Terms forbid it).
- **AI.** The Anthropic SDK stays out of the React Native bundle. The client sends only minimal fields; the server builds every prompt.
- **Tiers.** Free is the whole reading and social product; Plus is the AI companion. Prices and what moves between tiers are Dustin's call.
- **Discord.** Do not delete or build on `apps/discord` until Dustin decides what it is for.
- **Production.** Never deploy, tag, release or run production DDL from a session, except a table drop Dustin approved on a card with row counts; a merge deploys. Back up and restore D1 only with d1-dump.

## Commands

- Install at the root; `npm run type-check` and `npm run lint` there.
