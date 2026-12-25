-- contract: nothing reads or writes any of these. The code stopped naming the first group in the change that added 0071, so run this
-- only after that deploy; the second group was already unnamed. The picks' era_label, auto_source, auto_confidence and
-- is_auto_discovered and the clubs' cadence hold values: how a pick was once found, shown nowhere.
-- clubs.verified_by stays: it is part of a table-level foreign key, which SQLite cannot drop without rebuilding clubs, and dropping
-- the old clubs table would cascade to every club's rows.
-- Hand-run after a checked backup, and only then merged: npx wrangler d1 migrations apply foxing --remote
ALTER TABLE `books` DROP COLUMN `mood_tags`;--> statement-breakpoint
ALTER TABLE `books` DROP COLUMN `content_warnings`;--> statement-breakpoint
ALTER TABLE `books` DROP COLUMN `pacing`;--> statement-breakpoint
ALTER TABLE `journal_posts` DROP COLUMN `related_post_ids`;--> statement-breakpoint
ALTER TABLE `club_threads` DROP COLUMN `expires_at`;--> statement-breakpoint
ALTER TABLE `club_threads` DROP COLUMN `is_ai_starter`;--> statement-breakpoint
ALTER TABLE `user_books` DROP COLUMN `mood_tags`;--> statement-breakpoint
ALTER TABLE `user_books` DROP COLUMN `personal_notes`;--> statement-breakpoint
ALTER TABLE `vocabulary` DROP COLUMN `ai_context`;--> statement-breakpoint
ALTER TABLE `push_tokens` DROP COLUMN `last_seen_at`;--> statement-breakpoint
ALTER TABLE `companion_threads` DROP COLUMN `mode`;--> statement-breakpoint
ALTER TABLE `clubs` DROP COLUMN `verified_at`;--> statement-breakpoint
ALTER TABLE `club_members` DROP COLUMN `seen_at`;--> statement-breakpoint
ALTER TABLE `club_meetings` DROP COLUMN `is_recurring`;--> statement-breakpoint
ALTER TABLE `external_book_club_picks` DROP COLUMN `era_label`;--> statement-breakpoint
ALTER TABLE `external_book_club_picks` DROP COLUMN `auto_source`;--> statement-breakpoint
ALTER TABLE `external_book_club_picks` DROP COLUMN `auto_confidence`;--> statement-breakpoint
ALTER TABLE `external_book_club_picks` DROP COLUMN `is_auto_discovered`;--> statement-breakpoint
ALTER TABLE `external_book_clubs` DROP COLUMN `cadence`;--> statement-breakpoint
ALTER TABLE `profiles` DROP COLUMN `custom_url`;--> statement-breakpoint
ALTER TABLE `profiles` DROP COLUMN `language_preference`;--> statement-breakpoint
ALTER TABLE `profiles` DROP COLUMN `theme_preference`;--> statement-breakpoint
DROP INDEX `books_source_type_idx`;
