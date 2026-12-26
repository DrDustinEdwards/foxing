-- A book a reader added from Open Library's search: its work there, so every reader who adds that work shares one book. Add-only: no row touched.
ALTER TABLE `books` ADD COLUMN `open_library_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `books_open_library_key_uq` ON `books` (`open_library_key`);
