-- Child safety reports, kept one year once sent to NCMEC. Add-only: a new table and a nullable column, no row touched.
CREATE TABLE `report_copies` (
	`id` text PRIMARY KEY NOT NULL,
	`record` text NOT NULL,
	`sent_at` integer,
	`sent_reference` text,
	`keep_until` integer
);--> statement-breakpoint
ALTER TABLE `reports` ADD `reported_image` text;
