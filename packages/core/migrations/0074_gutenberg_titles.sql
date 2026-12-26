-- Search offers a classic the catalog does not hold. gutenberg_titles holds the title and author of each English text in Project
-- Gutenberg's catalog feed (public domain), its rowid the Gutenberg id; the weekly sync fills it (domain/gutenberg.ts). Add-only.
CREATE VIRTUAL TABLE gutenberg_titles USING fts5(title, author, tokenize = 'porter unicode61 remove_diacritics 2');
