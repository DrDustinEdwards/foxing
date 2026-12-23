import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import {
  chunked,
  D1_MAX_BOUND_PARAMS,
  escapeLike,
  likeContains as contains,
} from "@dustinedwards/site-runtime/d1";
import { getTableName, is, type SQL, type SQLWrapper } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "./schema";
import { attachKv, type KvLike } from "./kv-cache";

export type Schema = typeof schema;
export type Db = DrizzleD1Database<Schema>;

/** Every table of the schema, by its name in the database. */
export const tableNames = Object.values(schema)
  .filter((entry) => is(entry, SQLiteTable))
  .map(getTableName);

// D1's statement limits (100 bound parameters) live in site-runtime ./d1, one copy for every site.
export {
  chunked,
  D1_MAX_BOUND_PARAMS,
  IN_LIST_CHUNK,
  inList,
  notInList,
  olderThan,
} from "@dustinedwards/site-runtime/d1";

/**
 * Rows of one shape as inserts that each stay inside D1's bound parameters. Drizzle also binds the columns a row leaves out and an
 * upsert's own values, so the size is measured on the statement and not counted by hand.
 */
export function insertChunks<Row, Query extends { toSQL(): { params: unknown[] } }>(
  rows: Row[],
  insert: (rows: Row[]) => Query,
): Query[] {
  if (rows.length === 0) return [];
  const [one, two] = [1, 2].map(
    (n) => insert(Array.from({ length: n }, () => rows[0])).toSQL().params.length,
  );
  const each = two - one;
  return chunked(rows, Math.max(1, Math.floor((D1_MAX_BOUND_PARAMS - (one - each)) / each))).map(
    insert,
  );
}

/** The longest text a LIKE pattern takes with a `%` at each end: D1 refuses a pattern over 50 bytes. */
const LIKE_TEXT_BYTES = 48;

/** Rows whose column holds `text`, or as much of its start as a pattern takes, so a long search still finds its book. */
export function likeContains(column: SQLWrapper, text: string): SQL {
  const letters = Array.from(text).slice(0, LIKE_TEXT_BYTES);
  while (new TextEncoder().encode(escapeLike(letters.join(""))).length > LIKE_TEXT_BYTES)
    letters.pop();
  return contains(column, letters.join(""));
}

// No read retry here: D1 retries read-only queries itself, up to two more times, and rolls back any retry that wrote
// (https://developers.cloudflare.com/d1/observability/debug-d1/#automatic-retries). A wrapper that retried every
// `all`/`raw` call also retried Drizzle's INSERT ... RETURNING, which runs through them.
export function createDb(d1: D1Database, kv?: KvLike | null): Db {
  return attachKv(drizzle(d1, { schema }), kv);
}

/** Whether a write failed for good: a row it points at (a book, a chapter) is not there, or its id is another row's. Drizzle keeps
 *  D1's own words in the cause. */
export function isRefusedRow(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause)
    if (/FOREIGN KEY constraint failed|UNIQUE constraint failed: \w+\.id\b/.test(e.message))
      return true;
  return false;
}
