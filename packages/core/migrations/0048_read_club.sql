ALTER TABLE `clubs` ADD `club_id` text REFERENCES `clubs`(`id`) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `clubs_club_idx` ON `clubs` (`club_id`);
