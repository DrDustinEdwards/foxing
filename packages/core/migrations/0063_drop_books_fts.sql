-- contract: search has read books_search since 0061. books_fts and its triggers are unread, and hold nothing books does not.
-- Dustin approved removing them (2026-12-23). Hand-run:
-- npx wrangler d1 migrations apply foxing --remote
DROP TRIGGER IF EXISTS `books_fts_ai`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `books_fts_ad`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `books_fts_au`;--> statement-breakpoint
DROP TABLE IF EXISTS `books_fts`;
