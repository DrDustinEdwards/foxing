-- The hue of a cover's one clear color (OKLCH, 0 to 359), for the book page's header; none for a brown or gray cover. Add-only.
ALTER TABLE `books` ADD `cover_hue` integer;
