ALTER TABLE `order_payments` ADD `disputed_cents` integer;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `dispute_id` text;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `recovered` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `order_payments` ADD `dispute_fee_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE `left_leaders` (
	`stripe_account_id` text PRIMARY KEY NOT NULL,
	`currency` text,
	`left_at` integer NOT NULL
);
