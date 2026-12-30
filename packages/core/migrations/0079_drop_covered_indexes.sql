-- contract: each index's one column, user_id, is the first column of another index on its table (activity_events_user_created_idx,
-- reading_goals_period_uq), which answers the same lookups. No row is touched.
-- Hand-run after a checked backup, and only then merged: npx wrangler d1 migrations apply foxing --remote
-- Undo: CREATE INDEX `activity_user_idx` ON `activity_events` (`user_id`);
--       CREATE INDEX `goals_user_idx` ON `reading_goals` (`user_id`);
DROP INDEX `activity_user_idx`;--> statement-breakpoint
DROP INDEX `goals_user_idx`;
