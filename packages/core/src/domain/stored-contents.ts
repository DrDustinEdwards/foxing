// The contents list in a stored book's manifest.json, written again from the book's own nav or NCX so each entry keeps its anchor.
// Books unpacked before the importer kept anchors list only files, so a chapter that starts part way down a file cannot be opened
// from the contents. Only manifest.json changes; the manifest as it was is kept once under reader-undo/<slug>/ to put back.
import { and, asc, eq, gt, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db";
import { books } from "../schema";
import { storedBookReader } from "./chapters";
import { tocLinks } from "./epub-explode";
import { contentsFromNav, contentsFromNcx, readPackage } from "./epub-package";

const manifestKey = (slug: string) => `reader/${slug}/manifest.json`;
const undoKey = (slug: string) => `reader-undo/${slug}/manifest.json`;
const MANIFEST_TYPE = { httpMetadata: { contentType: "application/webpub+json" } };

type Outcome = "changed" | "same";

/** Gives one stored book's contents their anchors. "same" when they already have them, or the book has no contents of its own. */
async function refreshStoredContents(bucket: R2Bucket, slug: string): Promise<Outcome> {
  const stored = await bucket.get(manifestKey(slug));
  if (!stored) throw new Error("no stored manifest");
  const before = await stored.text();
  const manifest = JSON.parse(before) as { toc?: unknown };
  const read = storedBookReader(bucket, slug);
  const { navHref, ncxHref } = await readPackage(read);
  let toc = tocLinks(await contentsFromNav(read, navHref));
  if (toc.length === 0) toc = tocLinks(await contentsFromNcx(read, ncxHref));
  if (toc.length === 0 || JSON.stringify(toc) === JSON.stringify(manifest.toc)) return "same";
  // The first copy is the one to go back to: a second run must not replace it with a manifest this already changed.
  if (!(await bucket.head(undoKey(slug)))) await bucket.put(undoKey(slug), before, MANIFEST_TYPE);
  await bucket.put(manifestKey(slug), JSON.stringify({ ...manifest, toc }), MANIFEST_TYPE);
  return "changed";
}

/** Puts back the manifest kept by refreshStoredContents. "same" when none was kept. */
async function restoreStoredContents(bucket: R2Bucket, slug: string): Promise<Outcome> {
  const kept = await bucket.get(undoKey(slug));
  if (!kept) return "same";
  await bucket.put(manifestKey(slug), await kept.text(), MANIFEST_TYPE);
  return "changed";
}

/**
 * The catalog's stored books, a few a call in slug order: each one's contents refreshed, or with `undo` put back. `next` is the
 * `after` of the following call, null when this one reached the end.
 */
export async function refreshCatalogContents(
  db: Db,
  bucket: R2Bucket,
  opts: { limit: number; after?: string; undo?: boolean },
): Promise<{
  changed: string[];
  same: number;
  failed: { slug: string; error: string }[];
  remaining: number;
  next: string | null;
}> {
  const stored = and(eq(books.sourceType, "catalog"), isNotNull(books.epubUrl));
  const batch = await db
    .select({ slug: books.slug })
    .from(books)
    .where(opts.after ? and(stored, gt(books.slug, opts.after)) : stored)
    .orderBy(asc(books.slug))
    .limit(opts.limit);
  const changed: string[] = [];
  const failed: { slug: string; error: string }[] = [];
  let same = 0;
  for (const { slug } of batch) {
    try {
      const outcome = await (opts.undo ? restoreStoredContents : refreshStoredContents)(
        bucket,
        slug,
      );
      if (outcome === "changed") changed.push(slug);
      else same++;
    } catch (err) {
      failed.push({ slug, error: err instanceof Error ? err.message : String(err) });
    }
  }
  const last = batch.at(-1)?.slug;
  const [{ n }] = last
    ? await db
        .select({ n: sql<number>`count(*)` })
        .from(books)
        .where(and(stored, gt(books.slug, last)))
    : [{ n: 0 }];
  return { changed, same, failed, remaining: n, next: n > 0 ? (last ?? null) : null };
}
