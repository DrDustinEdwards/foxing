-- What an uploaded book takes in storage, so a reader's own books can be held to a total. Add-only: no row touched (there are no uploads yet).
ALTER TABLE `books` ADD COLUMN `file_bytes` integer;
