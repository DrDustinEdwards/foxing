-- contract: one goal to a period, which needs the duplicates gone first. THIS DELETES USER ROWS: where a reader holds several
-- goals of one type for one period, the newest stays and the older ones go. No other row is touched.
DELETE FROM `reading_goals` WHERE EXISTS (
  SELECT 1 FROM `reading_goals` AS `newer`
  WHERE newer.`user_id` = reading_goals.`user_id` AND newer.`type` = reading_goals.`type`
    AND newer.`period_type` = reading_goals.`period_type` AND newer.`year` = reading_goals.`year`
    AND ifnull(newer.`month`, 0) = ifnull(reading_goals.`month`, 0)
    AND ifnull(newer.`week`, 0) = ifnull(reading_goals.`week`, 0)
    AND (newer.`created_at`, newer.rowid) > (reading_goals.`created_at`, reading_goals.rowid)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reading_goals_period_uq` ON `reading_goals` (`user_id`, `type`, `period_type`, `year`, ifnull(`month`, 0), ifnull(`week`, 0));
