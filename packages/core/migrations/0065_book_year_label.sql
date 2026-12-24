-- What the page shows when a plain year would mislead: "c. 380 BC", "1905–1922". publication_year stays the sort key.
ALTER TABLE books ADD COLUMN year_label TEXT;
