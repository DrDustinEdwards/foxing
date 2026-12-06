CREATE TABLE `sync_changes` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`resource` text NOT NULL,
	`row_id` text NOT NULL,
	`at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX `sync_changes_user_seq_idx` ON `sync_changes` (`user_id`,`seq`);--> statement-breakpoint
CREATE TRIGGER `sync_annotations_ins` AFTER INSERT ON `annotations` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'annotation',NEW.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_annotations_upd` AFTER UPDATE ON `annotations` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'annotation',NEW.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_annotations_del` AFTER DELETE ON `annotations` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (OLD.`user_id`,'annotation',OLD.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_user_books_ins` AFTER INSERT ON `user_books` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'user_book',NEW.`book_id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_user_books_upd` AFTER UPDATE ON `user_books` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'user_book',NEW.`book_id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_user_books_del` AFTER DELETE ON `user_books` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (OLD.`user_id`,'user_book',OLD.`book_id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_reading_sessions_ins` AFTER INSERT ON `reading_sessions` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'session',NEW.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_reading_sessions_upd` AFTER UPDATE ON `reading_sessions` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'session',NEW.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_reading_sessions_del` AFTER DELETE ON `reading_sessions` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (OLD.`user_id`,'session',OLD.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_vocabulary_ins` AFTER INSERT ON `vocabulary` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'vocabulary',NEW.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_vocabulary_upd` AFTER UPDATE ON `vocabulary` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'vocabulary',NEW.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_vocabulary_del` AFTER DELETE ON `vocabulary` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (OLD.`user_id`,'vocabulary',OLD.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_diary_entries_ins` AFTER INSERT ON `diary_entries` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'diary',NEW.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_diary_entries_upd` AFTER UPDATE ON `diary_entries` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (NEW.`user_id`,'diary',NEW.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;--> statement-breakpoint
CREATE TRIGGER `sync_diary_entries_del` AFTER DELETE ON `diary_entries` BEGIN INSERT INTO `sync_changes` (`user_id`,`resource`,`row_id`,`at`) VALUES (OLD.`user_id`,'diary',OLD.`id`,CAST(unixepoch('subsec')*1000 AS integer)); END;
