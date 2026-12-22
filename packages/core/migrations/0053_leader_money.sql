ALTER TABLE `order_payments` ADD `dispute_fee_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `leader_account` text;--> statement-breakpoint
CREATE TABLE `left_leaders` (
	`stripe_account_id` text PRIMARY KEY NOT NULL,
	`currency` text,
	`left_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX `order_payments_leader_account_idx` ON `order_payments` (`leader_account`);
