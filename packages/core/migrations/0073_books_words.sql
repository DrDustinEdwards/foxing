-- Search finds a book by its characters and subject. books_words holds each book's title, author and generated description
-- (book_ai_cache, action book_description) as whole, stemmed words, beside books_search's trigrams. Add-only.
CREATE VIRTUAL TABLE books_words USING fts5(title, author, about, book_id UNINDEXED, tokenize = 'porter unicode61 remove_diacritics 2');--> statement-breakpoint
INSERT INTO books_words(title, author, about, book_id)
SELECT title, author, (SELECT json_extract(c.content, '$') FROM book_ai_cache c WHERE c.book_id = books.id AND c.action = 'book_description'), id
FROM books;--> statement-breakpoint
CREATE TRIGGER books_words_ai AFTER INSERT ON books BEGIN
  DELETE FROM books_words WHERE book_id = new.id;
  INSERT INTO books_words(title, author, about, book_id)
  VALUES (new.title, new.author, (SELECT json_extract(c.content, '$') FROM book_ai_cache c WHERE c.book_id = new.id AND c.action = 'book_description'), new.id);
END;--> statement-breakpoint
CREATE TRIGGER books_words_au AFTER UPDATE OF title, author ON books BEGIN
  UPDATE books_words SET title = new.title, author = new.author WHERE book_id = new.id;
END;--> statement-breakpoint
CREATE TRIGGER books_words_ad AFTER DELETE ON books BEGIN
  DELETE FROM books_words WHERE book_id = old.id;
END;--> statement-breakpoint
CREATE TRIGGER books_words_about_ai AFTER INSERT ON book_ai_cache WHEN new.action = 'book_description' BEGIN
  UPDATE books_words SET about = json_extract(new.content, '$') WHERE book_id = new.book_id;
END;--> statement-breakpoint
CREATE TRIGGER books_words_about_au AFTER UPDATE OF content ON book_ai_cache WHEN new.action = 'book_description' BEGIN
  UPDATE books_words SET about = json_extract(new.content, '$') WHERE book_id = new.book_id;
END;--> statement-breakpoint
CREATE TRIGGER books_words_about_ad AFTER DELETE ON book_ai_cache WHEN old.action = 'book_description' BEGIN
  UPDATE books_words SET about = NULL WHERE book_id = old.book_id;
END;
