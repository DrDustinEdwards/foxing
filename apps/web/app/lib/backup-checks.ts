// What the nightly dump must leave out, carry and count (d1-dump's runCheckedBackup checks them).
// EXCLUDED because a backup copy is one more place a credential could leak from, and restoring one revives it:
// session (bearer tokens), verification (one-time values), account (Google/Apple links; recreated at next sign-in),
// push_tokens and push_tickets (anyone holding a token can push; the app registers again), preview_links (a restore would bring back a
// revoked link), connections (a restore would bring back one the reader turned off). dictionary_words is excluded for another reason: it is Wiktionary's public text, 1.4 million rows that
// scripts/dictionary loads again from the source. Passkeys are KEPT: public keys only, and readers would otherwise add theirs again.
// FTS5 tables are not excluded: d1-dump skips shadow tables and dumps these through their columns with rowid.
// d1-dump fails the night on a dumped column named for a credential (allow it below with a reason) and on an excluded
// name that is not a table, so a table dropped by a migration leaves this list too.
export const BACKUP_EXCLUDE = [
  "session",
  "verification",
  "account",
  "push_tokens",
  "push_tickets",
  "preview_links",
  "connections",
  "dictionary_words",
] as const;

export const BACKUP_CREDENTIAL_ALLOW: Record<string, string> = {
  "passkey.credential_id": "a passkey's public credential id; the table holds only public keys",
};

// Written by the operator alone, so the count read after the dump matches unless it lost rows; reader-written tables
// and cron-inserted ones change between the reads and are left out: `books` among them, since a reader adding a book from
// Open Library or importing one writes a row. A run whose counted tables all dumped empty fails too.
export const BACKUP_COUNTED_TABLES = [
  "book_awards",
  "book_of_the_month",
  "external_book_clubs",
  "external_book_club_picks",
  "journal_posts",
  "journal_slug_redirects",
  "media",
  "announcements",
] as const;
