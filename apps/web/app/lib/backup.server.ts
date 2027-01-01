// Nightly D1 backup from the scheduled handler. d1-dump writes one JSON object per table into BACKUPS (`wrangler d1 export`
// fails on our FTS5 tables); the Journal's pictures, COVERS, the Journal's earlier bytes, writers' releases, readers'
// uploaded books and the pictures in readers' posts are copied under files/ by backupFiles, and Capsid's off-account copy takes files/. Restore: the d1-dump README.
// NOT BACKED UP: APP_KV (caches, counters, the push cursor; rebuilt or restarted), CLUB_ROOM (fan-out only),
// RATE_LIMITER (expiring counters), BACKUPS (the copy itself), MEDIA sizes/ (resized pictures, made again), and the catalog's part of MEDIA (public-domain EPUBs and
// their exploded reader files, fetchable again; 3.4 GB in 73,000 files would never finish a pass).
import { createSiteBackup } from "@dustinedwards/d1-dump";
import { tableNames } from "@foxing/core";
import { BACKUP_COUNTED_TABLES, BACKUP_CREDENTIAL_ALLOW, BACKUP_EXCLUDE } from "./backup-checks";

/** Each reader-files pass stops here, so the three fit the reader-backup job's four minutes (cron-jobs.ts); the next night goes on. */
const READER_PASS_MS = 75_000;

/** Every table of the schema but the excluded ones, so a new table is required from the day it exists. */
const REQUIRED = tableNames.filter((name) => !(BACKUP_EXCLUDE as readonly string[]).includes(name));

const FILES: NonNullable<Parameters<typeof createSiteBackup<Env>>[0]["files"]> = [
  { name: "journal", prefix: "journal/", source: (env) => env.MEDIA },
  { name: "covers", source: (env) => env.COVERS },
  // What exists nowhere else under reader/: writers' releases and readers' uploads. Catalog books come from their source again.
  {
    name: "releases",
    prefix: "reader/r_",
    source: (env) => env.MEDIA,
    timeBudgetMs: READER_PASS_MS,
  },
  {
    name: "uploads",
    prefix: "reader/u_",
    source: (env) => env.MEDIA,
    timeBudgetMs: READER_PASS_MS,
  },
  // The pictures readers post in their clubs and reads (core domain/post-photos.ts).
  {
    name: "post-photos",
    prefix: "post-photos/",
    source: (env) => env.MEDIA,
    timeBudgetMs: READER_PASS_MS,
  },
  {
    name: "journal-revisions",
    prefix: "journal-media/",
    source: (env) => env.BACKUPS,
  },
];
/** Each set's name, for the operator's tools. */
export const BACKUP_FILES = FILES.map((set) => set.name);

/**
 * Dump, check, then mark complete and prune (runCheckedBackup). A dump failing its checks is left without the marker and
 * throws BackupIncomplete, so the failure shows as a failed Cron and the health age grows toward its 26 hour warning.
 * The Journal's earlier and deleted bytes sit in BACKUPS journal-media/, outside files/, so they are copied to
 * files/journal-revisions/ in the same bucket, where the revert path keeps reading the originals.
 */
const backup = createSiteBackup<Env>({
  dump: {
    // Gzipped, and 14 days here: the Amazon copy (capsid-backups) holds the weekly and monthly history.
    compress: true,
    retention: { policy: { daily: 14, weekly: 0, monthly: 0 } },

    exclude: [...BACKUP_EXCLUDE],
    required: REQUIRED,
    counted: [...BACKUP_COUNTED_TABLES],
    credentials: { allow: BACKUP_CREDENTIAL_ALLOW },
  },
  files: FILES,
});

export const runBackup = async (env: Env): Promise<void> => {
  await backup.runBackup(env);
};

export const runMediaBackup = (env: Env) =>
  backup.runFilesBackup(env, ["journal", "journal-revisions"]);

export const runReaderBackup = (env: Env) =>
  backup.runFilesBackup(env, ["releases", "uploads", "post-photos"]);

export const runCoversBackup = (env: Env) => backup.runFilesBackup(env, ["covers"]);

export const backupStatus = (env: Env, now?: Date) => backup.status(env, now);
