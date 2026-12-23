ALTER TABLE `order_payments` ADD `disputed_cents` integer;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `dispute_id` text;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `recovered` integer DEFAULT false NOT NULL;
