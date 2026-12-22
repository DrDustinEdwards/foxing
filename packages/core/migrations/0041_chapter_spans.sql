-- The pieces of the book's files each chapter covers, so the server can place a reading position in its chapter from this table alone.
-- Additive: one nullable column on a table nothing reads yet.
ALTER TABLE `book_chapters` ADD `spans` text;
