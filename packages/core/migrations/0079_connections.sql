-- An assistant outside Foxing that a reader connected to their account. Add-only.
CREATE TABLE `connections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`app` text NOT NULL,
	`key_hash` text NOT NULL,
	`last_used_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connections_key_hash_unique` ON `connections` (`key_hash`);
--> statement-breakpoint
CREATE INDEX `connections_user_idx` ON `connections` (`user_id`);
