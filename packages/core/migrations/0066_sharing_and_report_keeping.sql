-- When a reader agreed that an AI model reads what they share before others see it, and what the nightly clean-up must leave alone.
-- Add-only: a nullable column and a new table, no row touched.
ALTER TABLE `profiles` ADD `share_consent_at` integer;--> statement-breakpoint
CREATE TABLE `kept_records` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL
);
