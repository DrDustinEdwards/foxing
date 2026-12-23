ALTER TABLE `books` ADD `price_cents` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `book_id` text REFERENCES books(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `orders_book_idx` ON `orders` (`book_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_pending_book_uq` ON `orders` (`user_id`,`book_id`) WHERE status = 'pending' AND book_id IS NOT NULL;
