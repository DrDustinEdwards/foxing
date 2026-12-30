-- Which listing sent a sign-up (apps/web/app/lib/signup-source.ts); null when none did. Add-only: no row touched.
ALTER TABLE `user` ADD COLUMN `signup_source` text;
