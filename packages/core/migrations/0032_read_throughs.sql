CREATE TABLE `read_throughs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`book_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`progress_pct` real DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT `read_throughs_finish_after_start` CHECK(`finished_at` IS NULL OR `finished_at` >= `started_at`)
);--> statement-breakpoint
CREATE INDEX `read_throughs_ub_idx` ON `read_throughs` (`user_id`,`book_id`);--> statement-breakpoint
INSERT INTO `read_throughs` (`id`, `user_id`, `book_id`, `started_at`, `finished_at`, `progress_pct`)
SELECT lower(hex(randomblob(12))), `user_id`, `book_id`,
  CASE WHEN `status` = 'finished' THEN min(coalesce(`started_at`, coalesce(`finished_at`, `updated_at`)), coalesce(`finished_at`, `updated_at`)) ELSE coalesce(`started_at`, `created_at`) END,
  CASE WHEN `status` = 'finished' THEN coalesce(`finished_at`, `updated_at`) END,
  CASE WHEN `status` = 'finished' THEN 100 ELSE `progress_pct` END
FROM `user_books` WHERE `status` IN ('reading', 'finished');
