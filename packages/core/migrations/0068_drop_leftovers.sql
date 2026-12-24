-- contract: nothing reads or writes any of these. club_schedule is moved into read_chapters by hand first, and
-- club_books holds one test club's current book, which clubs.current_book_id has. books.rendered_texts is a cache nothing reads.
-- The other columns are empty, or hold only their default (clubs.club_type, custom_shelves.position). The three updated_at
-- indexes serve no query: every read of those tables starts from a reader, a book or a club.
-- The class columns (orders.seat_count, payer_name, payer_email, invoice_ref and clubs.seats_paid) are read by the site until the
-- commit "Remove the unbuilt class feature" is live: run this only after that deploy.
-- Hand-run after a checked backup, and only then merged: npx wrangler d1 migrations apply foxing --remote
DROP TABLE `club_schedule`;--> statement-breakpoint
DROP TABLE `club_books`;--> statement-breakpoint
ALTER TABLE `books` DROP COLUMN `rendered_texts`;--> statement-breakpoint
ALTER TABLE `clubs` DROP COLUMN `reading_pace`;--> statement-breakpoint
ALTER TABLE `clubs` DROP COLUMN `chapters_per_week`;--> statement-breakpoint
ALTER TABLE `clubs` DROP COLUMN `club_type`;--> statement-breakpoint
ALTER TABLE `clubs` DROP COLUMN `bookstore`;--> statement-breakpoint
ALTER TABLE `club_threads` DROP COLUMN `chapter`;--> statement-breakpoint
ALTER TABLE `annotations` DROP COLUMN `chapter`;--> statement-breakpoint
ALTER TABLE `profiles` DROP COLUMN `checkout_started_at`;--> statement-breakpoint
ALTER TABLE `orders` DROP COLUMN `stripe_transfer_id`;--> statement-breakpoint
ALTER TABLE `club_posts` DROP COLUMN `audio_key`;--> statement-breakpoint
ALTER TABLE `custom_shelves` DROP COLUMN `position`;--> statement-breakpoint
ALTER TABLE `external_book_club_picks` DROP COLUMN `picked_at`;--> statement-breakpoint
ALTER TABLE `external_book_club_picks` DROP COLUMN `era_start_year`;--> statement-breakpoint
ALTER TABLE `external_book_club_picks` DROP COLUMN `era_end_year`;--> statement-breakpoint
DROP INDEX `diary_updated_idx`;--> statement-breakpoint
DROP INDEX `user_books_updated_idx`;--> statement-breakpoint
DROP INDEX `annotations_updated_idx`;--> statement-breakpoint
DROP INDEX `orders_invoice_idx`;--> statement-breakpoint
ALTER TABLE `orders` DROP COLUMN `invoice_ref`;--> statement-breakpoint
ALTER TABLE `orders` DROP COLUMN `payer_name`;--> statement-breakpoint
ALTER TABLE `orders` DROP COLUMN `payer_email`;--> statement-breakpoint
ALTER TABLE `orders` DROP COLUMN `seat_count`;--> statement-breakpoint
ALTER TABLE `clubs` DROP COLUMN `seats_paid`;
