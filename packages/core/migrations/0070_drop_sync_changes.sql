-- contract: nothing reads sync_changes. GET /sync is gone; the web and the phone only push (POST /sync). The triggers go first:
-- each one writes to the table. The index goes with the table.
-- The account erase stops clearing this table in the commit before this one: run this right after that deploy.
-- Hand-run after a checked backup, and only then merged: npx wrangler d1 migrations apply foxing --remote
DROP TRIGGER `sync_annotations_ins`;--> statement-breakpoint
DROP TRIGGER `sync_annotations_upd`;--> statement-breakpoint
DROP TRIGGER `sync_annotations_del`;--> statement-breakpoint
DROP TRIGGER `sync_user_books_ins`;--> statement-breakpoint
DROP TRIGGER `sync_user_books_upd`;--> statement-breakpoint
DROP TRIGGER `sync_user_books_del`;--> statement-breakpoint
DROP TRIGGER `sync_reading_sessions_ins`;--> statement-breakpoint
DROP TRIGGER `sync_reading_sessions_upd`;--> statement-breakpoint
DROP TRIGGER `sync_reading_sessions_del`;--> statement-breakpoint
DROP TRIGGER `sync_vocabulary_ins`;--> statement-breakpoint
DROP TRIGGER `sync_vocabulary_upd`;--> statement-breakpoint
DROP TRIGGER `sync_vocabulary_del`;--> statement-breakpoint
DROP TRIGGER `sync_diary_entries_ins`;--> statement-breakpoint
DROP TRIGGER `sync_diary_entries_upd`;--> statement-breakpoint
DROP TRIGGER `sync_diary_entries_del`;--> statement-breakpoint
DROP TABLE `sync_changes`;
