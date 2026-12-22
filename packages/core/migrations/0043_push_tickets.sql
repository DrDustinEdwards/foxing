CREATE TABLE `push_tickets` (
	`ticket_id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX `push_tickets_created_idx` ON `push_tickets` (`created_at`);
