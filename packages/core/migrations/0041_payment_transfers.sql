ALTER TABLE `order_payments` ADD `stripe_transfer_id` text;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `reversed_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `settled_at` integer;--> statement-breakpoint
ALTER TABLE `leader_accounts` ADD `owed_cents` integer DEFAULT 0 NOT NULL;
