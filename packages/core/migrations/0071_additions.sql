-- One column and the indexes that back rules the code kept by reading before it wrote. Add-only: no row touched.
-- What a posted picture shows, in its writer's words: the picture's alt text.
ALTER TABLE `club_posts` ADD COLUMN `image_alt` text;--> statement-breakpoint
-- A reader's activity, newest first.
CREATE INDEX `activity_events_user_created_idx` ON `activity_events` (`user_id`, `created_at`);--> statement-breakpoint
-- One open trip through a book for each reader.
CREATE UNIQUE INDEX `read_throughs_open_uq` ON `read_throughs` (`user_id`, `book_id`) WHERE finished_at IS NULL;--> statement-breakpoint
-- One username, however it is capitalized.
CREATE UNIQUE INDEX `profiles_username_nocase_uq` ON `profiles` (`username` COLLATE NOCASE);--> statement-breakpoint
-- One pick a month for each celebrity book club; a pick with no month is not held to it.
CREATE UNIQUE INDEX `external_picks_month_uq` ON `external_book_club_picks` (`club_id`, `pick_year`, `pick_month`);--> statement-breakpoint
-- A picture belongs to one post.
CREATE UNIQUE INDEX `club_posts_image_key_uq` ON `club_posts` (`image_key`) WHERE image_key IS NOT NULL;
