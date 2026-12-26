-- Local dev seed: fake catalog books, enough for the browser specs (genres, eras, a second page of results, recommendations, and the welcome flow's starter books). Idempotent.
INSERT OR IGNORE INTO books
  (id, title, author, author_slug, slug, source, source_type, language, publication_year, subjects, is_staff_pick, rating_count, created_at, updated_at)
VALUES
  ('seed_book_1', 'The Time Machine', 'H. G. Wells', 'h-g-wells', 'the-time-machine-seed', 'gutenberg', 'catalog', 'en', 1895, '["science-fiction"]', 1, 0, unixepoch() * 1000, unixepoch() * 1000),
  ('seed_book_2', 'Frankenstein', 'Mary Shelley', 'mary-shelley', 'frankenstein-seed', 'gutenberg', 'catalog', 'en', 1818, '["horror"]', 0, 0, unixepoch() * 1000, unixepoch() * 1000),
  ('seed_book_3', 'The Yellow Wallpaper', 'Charlotte Perkins Gilman', 'charlotte-perkins-gilman', 'the-yellow-wallpaper-seed', 'gutenberg', 'catalog', 'en', 1892, '["short-stories"]', 0, 0, unixepoch() * 1000, unixepoch() * 1000),
  ('seed_book_4', 'Meditations', 'Marcus Aurelius', 'marcus-aurelius', 'meditations-seed', 'gutenberg', 'catalog', 'en', NULL, '["philosophy"]', 1, 0, unixepoch() * 1000, unixepoch() * 1000),
  ('seed_book_5', 'Pride and Prejudice', 'Jane Austen', 'jane-austen', 'pride-and-prejudice-seed', 'gutenberg', 'catalog', 'en', 1813, '["romance"]', 0, 0, unixepoch() * 1000, unixepoch() * 1000),
  ('seed_book_6', 'Said the Fisherman', 'Marmaduke Pickthall', 'marmaduke-pickthall', 'said-the-fisherman-pickthall', 'gutenberg', 'catalog', 'en', 1903, '["adventure"]', 0, 0, unixepoch() * 1000, unixepoch() * 1000);

WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60)
INSERT OR IGNORE INTO books
  (id, title, author, author_slug, slug, source, source_type, language, publication_year, subjects, is_staff_pick, rating_count, created_at, updated_at)
SELECT 'seed_volume_' || i, 'The Seed Library, Volume ' || i, 'Sample Author', 'sample-author', 'the-seed-library-' || i, 'gutenberg', 'catalog', 'en', 1850 + i, '["adventure"]', 0, 0, unixepoch() * 1000, unixepoch() * 1000 FROM n;

-- A book Foxing holds no text for, as a book club pick makes one: e2e/authed/progress.spec.ts says a page in it by hand.
INSERT OR IGNORE INTO books
  (id, title, author, slug, source, source_type, language, rating_count, created_at, updated_at)
VALUES
  ('seed_community_1', 'Tom Lake', 'Ann Patchett', 'tom-lake-patchett', 'community', 'community', 'en', 0, unixepoch() * 1000, unixepoch() * 1000);

-- Recommendations offer only books with a file and a cover. The file is not in the local R2, so /read answers 404.
UPDATE books SET epub_url = '/epubs/' || slug || '.epub', cover_url = '/icon.svg' WHERE id LIKE 'seed_book_%';

-- The welcome flow offers award winners.
INSERT OR IGNORE INTO book_awards (id, book_id, award_slug, award_name, distinction, scope, created_at)
SELECT 'seed_award_' || id, id, 'seed-award', 'Seed Award', 'winner', 'international', unixepoch() * 1000 FROM books WHERE id LIKE 'seed_book_%';
