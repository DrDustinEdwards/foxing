-- An app that signs in for itself (foxing.app/mcp): the name it goes by, and whether the reader let it add and change. Add-only.
ALTER TABLE `connections` ADD `name` text;
--> statement-breakpoint
ALTER TABLE `connections` ADD `can_write` integer DEFAULT true NOT NULL;
