// Stage 2: explode each readable EPUB to an RWPM and upload to R2 foxing-epubs
// under reader/<slug>/. Idempotent (skips a book whose manifest.json already
// exists in R2 unless --force). Core imports its own files without an extension, so node needs the resolve hook.
//
//   node --import ./scripts/resolve-ts.mjs scripts/explode-epubs/stage2-explode.ts   # every book, to R2
//       --local                 write to out/ only
//       --slug <slug>           one book
//       --limit <n> --force     the first n, uploaded again
//
// R2 (S3 API) comes from env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import pLimit from "p-limit";
import { readerAssetContentType } from "../../apps/web/app/lib/reader-asset-type.ts";
import { explodeEpub } from "../../packages/core/src/domain/epub-explode.ts";
import { openZip } from "../../packages/core/src/domain/zip.ts";
import { existsInR2, KEY_PREFIX, numArg, R2_BUCKET, r2Client, strArg } from "./r2.ts";

const BOOK_CONCURRENCY = 6;
/** One stalled download must not hold a worker for good. */
const DOWNLOAD_MS = 120_000;

const args = process.argv.slice(2);
const LOCAL = args.includes("--local");
const FORCE = args.includes("--force");
const LIMIT = numArg("--limit");
const ONLY_SLUG = strArg("--slug");

const ROOT = process.cwd();
const REPORTS = resolve(ROOT, "scripts/explode-epubs/reports");
const OUT_DIR = resolve(ROOT, "scripts/explode-epubs/out");

const r2 = LOCAL ? null : r2Client();

async function putR2(key: string, body: Buffer, type: string): Promise<void> {
  if (!r2) return;
  await r2.send(
    new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: body, ContentType: type }),
  );
}

/**
 * After a book is uploaded again: the files an earlier run wrote under it and this one did not. They are no part of the book
 * any more, and would still be served under /reader-assets/<slug>/.
 */
async function removeLeftovers(slug: string, kept: Set<string>): Promise<void> {
  if (!r2) return;
  let token: string | undefined;
  do {
    const page = await r2.send(
      new ListObjectsV2Command({
        Bucket: R2_BUCKET,
        Prefix: `${KEY_PREFIX}/${slug}/`,
        ContinuationToken: token,
      }),
    );
    const gone = (page.Contents ?? []).flatMap((o) => (o.Key && !kept.has(o.Key) ? [o.Key] : []));
    if (gone.length)
      await r2.send(
        new DeleteObjectsCommand({
          Bucket: R2_BUCKET,
          Delete: { Objects: gone.map((Key) => ({ Key })) },
        }),
      );
    token = page.NextContinuationToken;
  } while (token);
}

function putLocal(slug: string, relPath: string, body: Buffer): void {
  const dest = join(OUT_DIR, slug, relPath);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, body);
}

interface Book {
  slug: string;
  epubUrl: string;
}
type Result =
  | { slug: string; status: "ok" | "skipped"; objects: number; stats?: unknown }
  | { slug: string; status: "failed"; error: string };

async function processBook(book: Book): Promise<Result> {
  const { slug, epubUrl } = book;
  const manifestKey = `${KEY_PREFIX}/${slug}/manifest.json`;

  if (r2 && !FORCE && (await existsInR2(r2, manifestKey))) {
    return { slug, status: "skipped", objects: 0 };
  }

  let buf: Buffer;
  try {
    const res = await fetch(epubUrl, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
    if (!res.ok) throw new Error(`download ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    return { slug, status: "failed", error: `download: ${(e as Error).message}` };
  }

  try {
    const source = {
      size: buf.length,
      read: async (offset: number, length: number) => buf.subarray(offset, offset + length),
    };
    const files = new Map<string, Buffer>();
    const { manifest, positionList, stats } = await explodeEpub(
      await openZip(source),
      async (path, _size, chunks) => {
        const held: Uint8Array[] = [];
        for await (const chunk of chunks) held.push(chunk);
        files.set(path, Buffer.concat(held));
      },
    );
    const manifestBuf = Buffer.from(JSON.stringify(manifest));
    const positionBuf = Buffer.from(JSON.stringify(positionList));

    if (LOCAL) {
      putLocal(slug, "manifest.json", manifestBuf);
      putLocal(slug, "position-list.json", positionBuf);
      for (const [path, body] of files) putLocal(slug, path, body);
    } else {
      // Resources first, manifest LAST so its presence signals a complete book
      // (the idempotency check keys on manifest.json).
      // Thunks, so the limit decides when each upload starts (a started promise cannot be limited).
      const fileLimit = pLimit(12);
      await Promise.all(
        [...files].map(([path, body]) =>
          fileLimit(() =>
            putR2(`${KEY_PREFIX}/${slug}/${path}`, body, readerAssetContentType(path)),
          ),
        ),
      );
      const positionKey = `${KEY_PREFIX}/${slug}/position-list.json`;
      await putR2(positionKey, positionBuf, "application/json");
      await putR2(manifestKey, manifestBuf, "application/webpub+json");
      if (FORCE) {
        const written = [...files.keys()].map((path) => `${KEY_PREFIX}/${slug}/${path}`);
        await removeLeftovers(slug, new Set([...written, positionKey, manifestKey]));
      }
    }

    return { slug, status: "ok", objects: files.size + 2, stats };
  } catch (e) {
    return { slug, status: "failed", error: `explode: ${(e as Error).message}` };
  }
}

async function main() {
  let work = JSON.parse(readFileSync(resolve(REPORTS, "work.json"), "utf-8")) as Book[];
  if (ONLY_SLUG) work = work.filter((b) => b.slug === ONLY_SLUG);
  if (LIMIT) work = work.slice(0, LIMIT);

  console.log(
    `[stage2] ${work.length} books | target=${LOCAL ? "local out/" : `R2 ${R2_BUCKET}/${KEY_PREFIX}`} | force=${FORCE}`,
  );

  const limit = pLimit(BOOK_CONCURRENCY);
  let ok = 0;
  let skipped = 0;
  let failed = 0;
  let objects = 0;
  const errors: Array<{ slug: string; error: string }> = [];
  let done = 0;

  await Promise.all(
    work.map((book) =>
      limit(async () => {
        const r = await processBook(book);
        done++;
        if (r.status === "ok") {
          ok++;
          objects += r.objects;
        } else if (r.status === "skipped") {
          skipped++;
        } else if (r.status === "failed") {
          failed++;
          errors.push({ slug: r.slug, error: r.error });
          console.error(`  FAILED ${r.slug}: ${r.error}`);
        }
        if (done % 25 === 0 || done === work.length) {
          console.log(`  ${done}/${work.length} ok=${ok} skipped=${skipped} failed=${failed}`);
        }
      }),
    ),
  );

  mkdirSync(REPORTS, { recursive: true });
  writeFileSync(
    resolve(REPORTS, "explode-report.json"),
    JSON.stringify({ ok, skipped, failed, objects, errors }, null, 2),
  );
  console.log(`\n[stage2] done: ok=${ok} skipped=${skipped} failed=${failed} objects~=${objects}`);
  if (errors.length) {
    console.log(`[stage2] ${errors.length} failures in reports/explode-report.json`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
