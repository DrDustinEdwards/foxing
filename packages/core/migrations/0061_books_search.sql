-- Search repeated books. The catalog import loaded books with INSERT OR REPLACE, which gives a replaced book a new rowid
-- without firing the delete trigger, so books_fts (found by rowid) kept one row per load. books_search replaces it: its
-- triggers find a book's row by book_id. Add-only, so the deploy applies it; books_fts is no longer read.
CREATE VIRTUAL TABLE books_search USING fts5(title, author, subjects_flat, book_id UNINDEXED, source_type UNINDEXED, tokenize = 'trigram');--> statement-breakpoint
INSERT INTO books_search(title, author, subjects_flat, book_id, source_type)
SELECT title, author, (SELECT coalesce(group_concat(je.value, ' '), '') FROM json_each(coalesce(books.subjects, '[]')) je), id, source_type
FROM books;--> statement-breakpoint
CREATE TRIGGER books_search_ai AFTER INSERT ON books BEGIN
  DELETE FROM books_search WHERE book_id = new.id;
  INSERT INTO books_search(title, author, subjects_flat, book_id, source_type)
  VALUES (new.title, new.author, (SELECT coalesce(group_concat(je.value, ' '), '') FROM json_each(coalesce(new.subjects, '[]')) je), new.id, new.source_type);
END;--> statement-breakpoint
CREATE TRIGGER books_search_ad AFTER DELETE ON books BEGIN
  DELETE FROM books_search WHERE book_id = old.id;
END;--> statement-breakpoint
CREATE TRIGGER books_search_au AFTER UPDATE OF title, author, subjects, source_type ON books BEGIN
  DELETE FROM books_search WHERE book_id = old.id;
  INSERT INTO books_search(title, author, subjects_flat, book_id, source_type)
  VALUES (new.title, new.author, (SELECT coalesce(group_concat(je.value, ' '), '') FROM json_each(coalesce(new.subjects, '[]')) je), new.id, new.source_type);
END;
