-- What Stripe would not end when its owner deleted their account, for the five-minute job to try again. Add-only: no row touched.
CREATE TABLE `left_billing` (
	`stripe_id` text PRIMARY KEY NOT NULL,
	`left_at` integer NOT NULL
);
