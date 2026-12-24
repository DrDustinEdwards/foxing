CREATE UNIQUE INDEX IF NOT EXISTS `reading_goals_period_uq` ON `reading_goals` (`user_id`, `type`, `period_type`, `year`, ifnull(`month`, 0), ifnull(`week`, 0));
