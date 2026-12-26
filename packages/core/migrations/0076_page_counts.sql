-- A reader says by hand where they are in a book Foxing holds no text for. books.page_count is the book's length as Open Library gives
-- it; user_books holds the reader's own copy: its page count when it differs, how they read it (print | ebook | audiobook), and an
-- audiobook's length in minutes. Add-only: no row touched.
ALTER TABLE `books` ADD COLUMN `page_count` integer;--> statement-breakpoint
ALTER TABLE `user_books` ADD COLUMN `page_count_override` integer;--> statement-breakpoint
ALTER TABLE `user_books` ADD COLUMN `format` text;--> statement-breakpoint
ALTER TABLE `user_books` ADD COLUMN `audio_minutes` integer;
