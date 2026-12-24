-- How many chapters a reader had finished when their account was deleted, since their reading goes and a refund still depends on it.
-- Add-only: a nullable column, no row touched.
ALTER TABLE `orders` ADD `chapters_finished` integer;
