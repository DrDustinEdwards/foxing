-- contract: Carrel now holds scheduled posts and updates and sends each at its time, so the Journal's scheduled_updates
-- (0011) is unused; it held 0 rows in production on 2026-12-05. The cron job carrel-schedules is now
-- site-api-maintenance, so its old cron_runs row goes too. Hand-run: npx wrangler d1 migrations apply foxing --remote
DROP INDEX IF EXISTS `scheduled_updates_due`;--> statement-breakpoint
DROP TABLE IF EXISTS `scheduled_updates`;--> statement-breakpoint
DELETE FROM `cron_runs` WHERE `name` = 'carrel-schedules';
