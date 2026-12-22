-- When a reader agreed that the companion may send their text to Anthropic; nothing is sent while it is null.
-- Additive: one nullable column.
ALTER TABLE `profiles` ADD `ai_consent_at` integer;
