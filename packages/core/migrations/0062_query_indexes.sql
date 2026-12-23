-- The lookups and account deletions that scanned a whole table: each index covers a query the app runs, or a foreign key whose
-- cascade would read every row. Additive: indexes only, no row touched.
CREATE INDEX IF NOT EXISTS `orders_status_idx` ON `orders` (`status`, `updated_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `order_payments_unsettled_idx` ON `order_payments` (`tried_at`, `paid_at`) WHERE settled_at IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `order_payments_refunded_idx` ON `order_payments` (`tried_at`, `paid_at`) WHERE refunded_cents > 0;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `books_added_by_idx` ON `books` (`added_by`, `source_type`) WHERE added_by IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `books_series_idx` ON `books` (`series_name`, `series_order`) WHERE series_name IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `book_awards_slug_idx` ON `book_awards` (`award_slug`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `clubs_from_poll_idx` ON `clubs` (`from_poll_id`) WHERE from_poll_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `clubs_want_list_idx` ON `clubs` (`want_list_id`) WHERE want_list_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_members_pay_by_idx` ON `club_members` (`pay_by`) WHERE pay_by IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_threads_author_idx` ON `club_threads` (`author_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_posts_author_idx` ON `club_posts` (`author_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_posts_parent_idx` ON `club_posts` (`parent_post_id`) WHERE parent_post_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_polls_creator_idx` ON `club_polls` (`created_by`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_polls_closes_idx` ON `club_polls` (`closes_at`) WHERE closes_at IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_poll_votes_user_idx` ON `club_poll_votes` (`user_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_meetings_date_idx` ON `club_meetings` (`meeting_date`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_meetings_creator_idx` ON `club_meetings` (`created_by`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_meetings_host_idx` ON `club_meetings` (`host_id`) WHERE host_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_meetings_read_idx` ON `club_meetings` (`read_id`) WHERE read_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `club_meeting_rsvps_user_idx` ON `club_meeting_rsvps` (`user_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `profiles_stripe_customer_idx` ON `profiles` (`stripe_customer_id`) WHERE stripe_customer_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `user_books_created_idx` ON `user_books` (`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `read_throughs_book_idx` ON `read_throughs` (`book_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reader_chapters_book_idx` ON `reader_chapters` (`book_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `sessions_book_idx` ON `reading_sessions` (`book_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `custom_shelf_books_book_idx` ON `custom_shelf_books` (`book_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `conversations_requested_by_idx` ON `conversations` (`requested_by`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `messages_sender_idx` ON `messages` (`sender_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_user_created_idx` ON `notifications` (`user_id`, `created_at`, `id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `admin_audit_log_at_idx` ON `admin_audit_log` (`performed_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `push_tokens_token_idx` ON `push_tokens` (`token`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reports_reporter_idx` ON `reports` (`reporter_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reports_reported_idx` ON `reports` (`reported_user_id`) WHERE reported_user_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reports_club_idx` ON `reports` (`club_id`) WHERE club_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reading_list_books_book_idx` ON `reading_list_books` (`book_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reading_list_books_added_by_idx` ON `reading_list_books` (`added_by`) WHERE added_by IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `orders_meeting_idx` ON `orders` (`meeting_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `orders_for_user_idx` ON `orders` (`for_user_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `orders_invoice_idx` ON `orders` (`invoice_ref`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `clubs_book_idx` ON `clubs` (`current_book_id`);
