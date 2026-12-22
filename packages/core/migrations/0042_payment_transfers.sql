ALTER TABLE `order_payments` ADD `leader_id` text REFERENCES `user`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `transfer_cents` integer;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `stripe_transfer_id` text;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `reversed_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `debt_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `settled_at` integer;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `tried_at` integer;--> statement-breakpoint
CREATE INDEX `order_payments_leader_idx` ON `order_payments` (`leader_id`);
