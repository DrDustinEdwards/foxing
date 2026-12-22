ALTER TABLE `clubs` ADD `is_writer` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `clubs_writer_uq` ON `clubs` (`creator_id`) WHERE is_writer = 1;--> statement-breakpoint
ALTER TABLE `books` ADD `free_chapters` integer;--> statement-breakpoint
ALTER TABLE `books` ADD `free_after_days` integer;--> statement-breakpoint
ALTER TABLE `books` ADD `open_to_clubs` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `books_on_page_idx` ON `books` (`added_by`) WHERE free_chapters IS NOT NULL;--> statement-breakpoint
ALTER TABLE `book_rights` ADD `not_in_select_at` integer;--> statement-breakpoint
ALTER TABLE `follows` ADD `share_email` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `follows` ADD `share_email_at` integer;--> statement-breakpoint
CREATE TABLE `writer_recommendations` (
	`writer_id` text NOT NULL,
	`recommended_id` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`writer_id`, `recommended_id`),
	FOREIGN KEY (`writer_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recommended_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `writer_recommendations_recommended_idx` ON `writer_recommendations` (`recommended_id`);
