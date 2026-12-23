-- One Book of the Month to a month: the check in the admin API could be passed twice by two requests at once.
CREATE UNIQUE INDEX IF NOT EXISTS `book_of_the_month_month_uq` ON `book_of_the_month` (`year`, `month`);--> statement-breakpoint
-- A discussion others wrote in outlives the account that started it. Its author_id then names the read's leader, whose it is to pin
-- and take down; this says the leader did not write it.
ALTER TABLE `club_threads` ADD COLUMN `author_gone` integer NOT NULL DEFAULT 0;
