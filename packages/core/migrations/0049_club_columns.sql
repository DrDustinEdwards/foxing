ALTER TABLE `clubs` ADD `welcome` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `rules` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `join_questions` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `member_can` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `place` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `shop_url` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `website_url` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `goal_books` integer;--> statement-breakpoint
ALTER TABLE `clubs` ADD `from_poll_id` text REFERENCES `club_polls`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `clubs` ADD `want_list_id` text REFERENCES `reading_lists`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `clubs` ADD `deleted_at` integer;--> statement-breakpoint
ALTER TABLE `clubs` ADD `is_forum` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `club_members` ADD `join_answers` text;--> statement-breakpoint
ALTER TABLE `club_members` ADD `rules_agreed_at` integer;--> statement-breakpoint
ALTER TABLE `club_members` ADD `notify` text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE `club_members` ADD `sees_money` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `club_members` ADD `seen_at` integer;--> statement-breakpoint
ALTER TABLE `club_members` ADD `threads_seen` text;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `host_id` text REFERENCES `user`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `series_id` text;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `read_id` text REFERENCES `clubs`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `from_chapter_id` text REFERENCES `book_chapters`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `to_chapter_id` text REFERENCES `book_chapters`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `price_cents` integer;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `cost_cents` integer;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `cost_note` text;--> statement-breakpoint
ALTER TABLE `club_meeting_rsvps` ADD `bringing` text;--> statement-breakpoint
ALTER TABLE `club_meeting_rsvps` ADD `attended` integer;--> statement-breakpoint
ALTER TABLE `club_polls` ADD `max_choices` integer;--> statement-breakpoint
ALTER TABLE `club_posts` ADD `image_key` text;--> statement-breakpoint
ALTER TABLE `club_posts` ADD `audio_key` text;--> statement-breakpoint
ALTER TABLE `club_posts` ADD `held_at` integer;--> statement-breakpoint
ALTER TABLE `club_threads` ADD `held_at` integer;--> statement-breakpoint
ALTER TABLE `annotations` ADD `held_at` integer;--> statement-breakpoint
ALTER TABLE `diary_entries` ADD `held_at` integer;--> statement-breakpoint
ALTER TABLE `club_threads` ADD `meeting_id` text REFERENCES `club_meetings`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `reading_list_books` ADD `added_by` text REFERENCES `user`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `diary_entries` ADD `club_id` text REFERENCES `clubs`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `meeting_id` text REFERENCES `club_meetings`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `for_user_id` text REFERENCES `user`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `gift_code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `clubs_forum_book_uq` ON `clubs` (`current_book_id`) WHERE is_forum = 1;--> statement-breakpoint
CREATE INDEX `club_meetings_series_idx` ON `club_meetings` (`series_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `club_threads_meeting_uq` ON `club_threads` (`meeting_id`);--> statement-breakpoint
CREATE INDEX `diary_club_idx` ON `diary_entries` (`club_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_gift_code_uq` ON `orders` (`gift_code`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_pending_meeting_uq` ON `orders` (`user_id`,`meeting_id`) WHERE status = 'pending' AND meeting_id IS NOT NULL;
