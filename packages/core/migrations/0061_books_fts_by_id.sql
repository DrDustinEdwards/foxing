-- contract: search repeated books. The catalog import loaded books with INSERT OR REPLACE, which gives a replaced book a new
-- rowid without firing the delete trigger, so books_fts (found by rowid) kept one row per load. The triggers now find a
-- book's row by book_id, and the index is rebuilt from books. books_fts holds nothing that books does not.
DROP TRIGGER IF EXISTS `books_fts_ai`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `books_fts_ad`;--> statement-breakpoint
DROP TRIGGER IF EXISTS `books_fts_au`;--> statement-breakpoint
DELETE FROM books_fts;--> statement-breakpoint
INSERT INTO books_fts(title, author, subjects_flat, book_id, source_type)
SELECT title, author, (SELECT coalesce(group_concat(je.value, ' '), '') FROM json_each(coalesce(books.subjects, '[]')) je), id, source_type
FROM books;--> statement-breakpoint
CREATE TRIGGER books_fts_ai AFTER INSERT ON books BEGIN
  DELETE FROM books_fts WHERE book_id = new.id;
  INSERT INTO books_fts(title, author, subjects_flat, book_id, source_type)
  VALUES (new.title, new.author, (SELECT coalesce(group_concat(je.value, ' '), '') FROM json_each(coalesce(new.subjects, '[]')) je), new.id, new.source_type);
END;--> statement-breakpoint
CREATE TRIGGER books_fts_ad AFTER DELETE ON books BEGIN
  DELETE FROM books_fts WHERE book_id = old.id;
END;--> statement-breakpoint
CREATE TRIGGER books_fts_au AFTER UPDATE OF title, author, subjects, source_type ON books BEGIN
  DELETE FROM books_fts WHERE book_id = old.id;
  INSERT INTO books_fts(title, author, subjects_flat, book_id, source_type)
  VALUES (new.title, new.author, (SELECT coalesce(group_concat(je.value, ' '), '') FROM json_each(coalesce(new.subjects, '[]')) je), new.id, new.source_type);
END;
