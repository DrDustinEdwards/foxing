// Stage 3: verify the explode run. Every book on the work list has its manifest in R2, a sample spread over the list parses
// and has chapters and positions, and with --base a sampled book's manifest and first chapter are served with
// X-Robots-Tag: noindex, which keeps duplicate book text out of search. Exits 1 when any of it is not so.
//
//   node scripts/explode-epubs/stage3-verify.ts
//   node scripts/explode-epubs/stage3-verify.ts --base https://foxing.app
import { readFileSync } from "node:fs";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import pLimit from "p-limit";
import { existsInR2, KEY_PREFIX, R2_BUCKET, r2Client, strArg } from "./r2.ts";

const SAMPLE = 8;
const BASE = strArg("--base");
const r2 = r2Client();

function problem(text: string) {
  console.error(`[stage3] ${text}`);
  process.exitCode = 1;
}

async function getJson(key: string): Promise<unknown> {
  const res = await r2.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  return JSON.parse((await res.Body?.transformToString()) ?? "");
}

/** The sampled book's first chapter file, or null when the book is not whole. */
async function checkBook(slug: string): Promise<string | null> {
  try {
    const manifest = (await getJson(`${KEY_PREFIX}/${slug}/manifest.json`)) as {
      readingOrder?: { href: string }[];
      links?: { rel?: string[] }[];
    };
    const positions = (await getJson(`${KEY_PREFIX}/${slug}/position-list.json`)) as {
      total?: number;
    };
    const chapters = manifest.readingOrder ?? [];
    const linked = (manifest.links ?? []).some((l) => l.rel?.includes("position-list"));
    console.log(
      `  ${slug}: readingOrder=${chapters.length} positions=${positions.total ?? 0} posLink=${linked}`,
    );
    if (chapters.length && positions.total && linked) return chapters[0].href;
    problem(`${slug} has no chapters, no positions, or no link to its positions`);
  } catch (e) {
    problem(`${slug}: ${String(e)}`);
  }
  return null;
}

async function checkServed(url: URL) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const robots = res.headers.get("x-robots-tag");
    console.log(`[stage3] served ${url} -> ${res.status}, X-Robots-Tag: ${robots ?? "(none)"}`);
    if (!res.ok) problem(`${url} answered ${res.status}`);
    else if (!robots?.includes("noindex")) problem(`${url} is served without noindex`);
  } catch (e) {
    problem(`${url} could not be read: ${String(e)}`);
  }
}

const work = JSON.parse(readFileSync(new URL("reports/work.json", import.meta.url), "utf-8")) as {
  slug: string;
}[];
console.log(`[stage3] verifying ${work.length} books`);
if (!work.length) problem("the work list is empty, so there is nothing to verify");

const limit = pLimit(12);
const present = await Promise.all(
  work.map((b) => limit(() => existsInR2(r2, `${KEY_PREFIX}/${b.slug}/manifest.json`))),
);
const missing = work.filter((_, i) => !present[i]).map((b) => b.slug);
if (missing.length)
  problem(`${missing.length} of ${work.length} have no manifest: ${missing.join(", ")}`);

const stored = work.filter((_, i) => present[i]);
const step = Math.max(1, Math.floor(stored.length / SAMPLE));
let served: { slug: string; chapter: string } | undefined;
for (const { slug } of stored.filter((_, i) => i % step === 0).slice(0, SAMPLE)) {
  const chapter = await checkBook(slug);
  if (chapter) served ??= { slug, chapter };
}

if (!BASE) console.log("[stage3] pass --base <url> to check what the site serves");
else if (!served) problem("no sampled book is whole, so there is none to check against --base");
else
  // The manifest and a chapter go through different branches of the Worker (apps/web/workers/hono-step.ts).
  for (const file of ["manifest.json", served.chapter])
    await checkServed(new URL(`/reader-assets/${served.slug}/${file}`, BASE));
