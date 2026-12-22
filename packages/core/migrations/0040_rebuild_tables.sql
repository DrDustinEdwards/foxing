-- The Foxing rebuild's tables and columns (plan item 2), all added at once and unused until the product merges. Additive: no row is
-- touched, every new column is nullable or has a default, and every new unique index is over columns the running code leaves null.
CREATE TABLE `book_chapters` (
	`id` text PRIMARY KEY NOT NULL,
	`book_id` text NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`href` text,
	`fragment` text,
	`start_progression` real DEFAULT 0 NOT NULL,
	`is_body` integer DEFAULT true NOT NULL,
	`status` text DEFAULT 'ready' NOT NULL,
	`ready_at` integer,
	`content_version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX `book_chapters_place_uq` ON `book_chapters` (`book_id`,`href`,coalesce(`fragment`, ''));--> statement-breakpoint
CREATE INDEX `book_chapters_book_idx` ON `book_chapters` (`book_id`,`position`);--> statement-breakpoint
CREATE TABLE `book_rights` (
	`book_id` text PRIMARY KEY NOT NULL,
	`basis` text NOT NULL,
	`statement` text NOT NULL,
	`stated_by` text,
	`stated_at` integer NOT NULL,
	FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`stated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);--> statement-breakpoint
CREATE TABLE `reader_chapters` (
	`read_through_id` text NOT NULL,
	`chapter_id` text NOT NULL,
	`user_id` text NOT NULL,
	`book_id` text NOT NULL,
	`reached_at` integer,
	`finished_at` integer,
	`revealed_at` integer,
	`source` text NOT NULL,
	PRIMARY KEY(`read_through_id`, `chapter_id`),
	FOREIGN KEY (`read_through_id`) REFERENCES `read_throughs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chapter_id`) REFERENCES `book_chapters`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX `reader_chapters_user_book_idx` ON `reader_chapters` (`user_id`,`book_id`);--> statement-breakpoint
CREATE INDEX `reader_chapters_chapter_idx` ON `reader_chapters` (`chapter_id`);--> statement-breakpoint
CREATE TABLE `read_chapters` (
	`club_id` text NOT NULL,
	`chapter_id` text NOT NULL,
	`position` integer NOT NULL,
	`opens_at` integer,
	`intro` text,
	`thread_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`club_id`, `chapter_id`),
	FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chapter_id`) REFERENCES `book_chapters`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`thread_id`) REFERENCES `club_threads`(`id`) ON UPDATE no action ON DELETE set null
);--> statement-breakpoint
CREATE INDEX `read_chapters_chapter_idx` ON `read_chapters` (`chapter_id`);--> statement-breakpoint
CREATE INDEX `read_chapters_opens_idx` ON `read_chapters` (`opens_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `read_chapters_thread_uq` ON `read_chapters` (`thread_id`);--> statement-breakpoint
CREATE TABLE `chapter_digests` (
	`chapter_id` text PRIMARY KEY NOT NULL,
	`text_hash` text NOT NULL,
	`summary` text NOT NULL,
	`characters` text NOT NULL,
	`model` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`chapter_id`) REFERENCES `book_chapters`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE TABLE `dictionary_words` (
	`language` text NOT NULL,
	`word` text NOT NULL,
	`senses` text NOT NULL,
	PRIMARY KEY(`language`, `word`)
);--> statement-breakpoint
CREATE TABLE `leader_accounts` (
	`user_id` text PRIMARY KEY NOT NULL,
	`stripe_account_id` text NOT NULL,
	`status` text DEFAULT 'incomplete' NOT NULL,
	`payouts_enabled` integer DEFAULT false NOT NULL,
	`country` text,
	`currency` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX `leader_accounts_stripe_account_id_unique` ON `leader_accounts` (`stripe_account_id`);--> statement-breakpoint
CREATE TABLE `order_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`stripe_invoice_id` text,
	`stripe_payment_intent_id` text,
	`amount_cents` integer NOT NULL,
	`fee_cents` integer DEFAULT 0 NOT NULL,
	`card_fee_cents` integer DEFAULT 0 NOT NULL,
	`refunded_cents` integer DEFAULT 0 NOT NULL,
	`paid_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX `order_payments_order_idx` ON `order_payments` (`order_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_payments_invoice_uq` ON `order_payments` (`stripe_invoice_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_payments_payment_intent_uq` ON `order_payments` (`stripe_payment_intent_id`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`kind` text NOT NULL,
	`club_id` text,
	`price_kind` text NOT NULL,
	`seat_count` integer DEFAULT 1 NOT NULL,
	`amount_cents` integer NOT NULL,
	`fee_cents` integer DEFAULT 0 NOT NULL,
	`card_fee_cents` integer DEFAULT 0 NOT NULL,
	`currency` text NOT NULL,
	`refunded_cents` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`transfer` text DEFAULT 'leader' NOT NULL,
	`period_end` integer,
	`ends_at_period_end` integer DEFAULT false NOT NULL,
	`provider` text DEFAULT 'stripe' NOT NULL,
	`provider_ref` text,
	`stripe_checkout_id` text,
	`stripe_subscription_id` text,
	`stripe_payment_intent_id` text,
	`stripe_transfer_id` text,
	`payer_name` text,
	`payer_email` text,
	`invoice_ref` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON UPDATE no action ON DELETE set null
);--> statement-breakpoint
CREATE INDEX `orders_user_idx` ON `orders` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `orders_club_idx` ON `orders` (`club_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_provider_ref_uq` ON `orders` (`provider`,`provider_ref`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_checkout_uq` ON `orders` (`stripe_checkout_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_subscription_uq` ON `orders` (`stripe_subscription_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_payment_intent_uq` ON `orders` (`stripe_payment_intent_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_pending_seat_uq` ON `orders` (`user_id`,`club_id`) WHERE status = 'pending' AND kind = 'seat';--> statement-breakpoint
CREATE UNIQUE INDEX `orders_pending_plus_uq` ON `orders` (`user_id`) WHERE status = 'pending' AND kind = 'plus';--> statement-breakpoint
ALTER TABLE `books` ADD `withdrawn_at` integer;--> statement-breakpoint
ALTER TABLE `books` ADD `withdrawn_by` text;--> statement-breakpoint
ALTER TABLE `books` ADD `ai_allowed` integer;--> statement-breakpoint
ALTER TABLE `books` ADD `file_status` text;--> statement-breakpoint
ALTER TABLE `books` ADD `file_problem` text;--> statement-breakpoint
ALTER TABLE `profiles` ADD `adult_confirmed_at` integer;--> statement-breakpoint
ALTER TABLE `annotations` ADD `chapter_id` text REFERENCES `book_chapters`(`id`) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `annotations` ADD `removed_at` integer;--> statement-breakpoint
ALTER TABLE `annotations` ADD `removed_by` text REFERENCES `user`(`id`) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `annotations` ADD `removed_reason` text;--> statement-breakpoint
CREATE INDEX `annotations_chapter_idx` ON `annotations` (`chapter_id`,`club_id`);--> statement-breakpoint
ALTER TABLE `club_members` ADD `own_copy` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `club_members` ADD `share_email` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `club_members` ADD `share_email_at` integer;--> statement-breakpoint
ALTER TABLE `club_members` ADD `pay_by` integer;--> statement-breakpoint
ALTER TABLE `club_threads` ADD `chapter_id` text REFERENCES `book_chapters`(`id`) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `club_threads` ADD `removed_reason` text;--> statement-breakpoint
CREATE UNIQUE INDEX `club_threads_chapter_uq` ON `club_threads` (`chapter_id`,`club_id`);--> statement-breakpoint
ALTER TABLE `clubs` ADD `timezone` text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE `clubs` ADD `starts_on` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `open_time` text DEFAULT '06:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `clubs` ADD `pace` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `self_paced` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `clubs` ADD `price_cents` integer;--> statement-breakpoint
ALTER TABLE `clubs` ADD `currency` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `price_kind` text;--> statement-breakpoint
ALTER TABLE `clubs` ADD `seats_paid` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `clubs` ADD `published_at` integer;--> statement-breakpoint
ALTER TABLE `clubs` ADD `finished_at` integer;--> statement-breakpoint
ALTER TABLE `clubs` ADD `cancelled_at` integer;--> statement-breakpoint
ALTER TABLE `notifications` ADD `deliver_at` integer;--> statement-breakpoint
ALTER TABLE `notifications` ADD `emailed_at` integer;--> statement-breakpoint
ALTER TABLE `notifications` ADD `dedupe_key` text;--> statement-breakpoint
CREATE INDEX `notifications_deliver_idx` ON `notifications` (`deliver_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe_uq` ON `notifications` (`user_id`,`dedupe_key`);--> statement-breakpoint
ALTER TABLE `reports` ADD `club_id` text REFERENCES `clubs`(`id`) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `reports` ADD `reported_text` text;--> statement-breakpoint
CREATE UNIQUE INDEX `reports_one_open_idx` ON `reports` (`reporter_id`,`target_type`,`target_id`) WHERE `status` = 'open';
