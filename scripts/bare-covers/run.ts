// The classics' covers as bare paintings, and the header color each lends its book page.
// Standard Ebooks keeps every cover's painting without the title plate at images/cover.jpg in the book's repository.
// Stages, each run by hand from the repository root, signed in as wrangler is:
//   node scripts/bare-covers/run.ts list     the catalog's Standard Ebooks books, from D1
//   node scripts/bare-covers/run.ts make     fetch each painting, write the cover, its sizes and its hue
//   node scripts/bare-covers/run.ts upload   put the covers in foxing-covers and the sizes in foxing-epubs (MEDIA)
//   node scripts/bare-covers/run.ts sql      write apply.sql and undo.sql (books.cover_url, books.cover_hue)
// The sizes are made here so the image service makes none: a month's free allowance is smaller than the catalog.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import sharp from "sharp";

const WEB_DIR = resolve(process.cwd(), "apps/web");
const OUT = resolve(process.cwd(), "scripts/bare-covers/reports");
const COVER_ORIGIN = "https://covers.foxing.app";
/** Past twice the widest a cover is shown on the web, and light enough for the phone app, which loads it whole. */
const COVER_WIDTH = 800;
/** Every width a page asks for (app/lib/images.ts), in both formats a browser is offered. */
const WIDTHS = [80, 130, 160, 240, 260, 480];
const FORMATS = ["avif", "webp"] as const;

type Work = { slug: string; epub_url: string; cover_url: string | null };
type Made = { slug: string; hue: number | null };

const report = <T>(name: string): T => JSON.parse(readFileSync(resolve(OUT, name), "utf-8")) as T;
function writeOut(name: string, body: string | Buffer) {
  const path = resolve(OUT, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  return path;
}

function wrangler(args: string[]): string {
  const proc = spawnSync("npx", ["wrangler", ...args], {
    cwd: WEB_DIR,
    encoding: "utf-8",
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === "win32",
  });
  if (proc.status !== 0)
    throw new Error(`wrangler ${args[0]} failed: ${proc.stderr || proc.stdout}`);
  return proc.stdout;
}

/** The book's repository: the stored EPUB's name, a translator's folder joined with an underscore. */
const repository = (epubUrl: string) =>
  epubUrl
    .replace(/^.*\/se\//, "")
    .replace(/\.epub$/, "")
    .replaceAll("/", "_");

function oklch(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [lr, lg, lb] = [lin(r / 255), lin(g / 255), lin(b / 255)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  return [lightness, Math.hypot(a, bb), ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360];
}

/**
 * The hue of the painting's one clear color, or none. Browns, oranges and yellows (hue 35 to 104) are what nearly
 * every old painting is made of, so they never count; a cool color reads as a color at less chroma than a warm one.
 */
export async function clearHue(painting: Buffer): Promise<number | null> {
  const { data } = await sharp(painting)
    .resize(60, 90, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const bins = Array.from({ length: 12 }, () => ({ n: 0, chroma: 0, x: 0, y: 0 }));
  for (let i = 0; i < data.length; i += 3) {
    const [lightness, chroma, hue] = oklch(data[i], data[i + 1], data[i + 2]);
    if (chroma < 0.04 || lightness < 0.15) continue;
    const bin = bins[Math.floor(hue / 30)];
    bin.n++;
    bin.chroma += chroma;
    bin.x += Math.cos((hue * Math.PI) / 180) * chroma;
    bin.y += Math.sin((hue * Math.PI) / 180) * chroma;
  }
  const clear = bins
    .filter((bin) => bin.n > 0)
    .map((bin) => ({
      share: bin.n / (data.length / 3),
      chroma: bin.chroma / bin.n,
      hue: Math.round(((Math.atan2(bin.y, bin.x) * 180) / Math.PI + 360) % 360) % 360,
    }))
    .filter(
      ({ share, chroma, hue }) =>
        !(hue >= 35 && hue < 105) &&
        share >= 0.07 &&
        chroma >= (hue >= 170 && hue < 310 ? 0.042 : 0.06),
    )
    .sort((a, b) => b.share * b.chroma - a.share * a.chroma)[0];
  return clear ? clear.hue : null;
}

function list() {
  const sql =
    "SELECT slug, epub_url, cover_url FROM books WHERE source='standard_ebooks' AND epub_url LIKE '%/se/%' ORDER BY slug;";
  const rows = (
    JSON.parse(wrangler(["d1", "execute", "foxing", "--remote", "--json", "--command", sql])) as [
      { results: Work[] },
    ]
  )[0].results;
  console.log(`${rows.length} books in ${writeOut("work.json", JSON.stringify(rows))}`);
}

async function make() {
  const work = report<Work[]>("work.json");
  const made: Made[] = existsSync(resolve(OUT, "made.json")) ? report<Made[]>("made.json") : [];
  const done = new Set(made.map((m) => m.slug));
  const missing: string[] = [];
  for (const book of work) {
    if (done.has(book.slug)) continue;
    const url = `https://raw.githubusercontent.com/standardebooks/${repository(book.epub_url)}/master/images/cover.jpg`;
    const response = await fetch(url);
    if (!response.ok) {
      missing.push(`${book.slug} ${response.status} ${url}`);
      continue;
    }
    const painting = Buffer.from(await response.arrayBuffer());
    const cover = await sharp(painting)
      .resize({ width: COVER_WIDTH })
      .jpeg({ quality: 76, mozjpeg: true })
      .toBuffer();
    writeOut(`covers/art/${book.slug}.jpg`, cover);
    for (const width of WIDTHS)
      for (const format of FORMATS)
        writeOut(
          `sizes/${format}/${width}/${book.slug}`,
          await sharp(cover)
            .resize({ width })
            [format]({ quality: format === "avif" ? 55 : 80 })
            .toBuffer(),
        );
    made.push({ slug: book.slug, hue: await clearHue(cover) });
    if (made.length % 25 === 0) writeOut("made.json", JSON.stringify(made));
  }
  writeOut("made.json", JSON.stringify(made));
  writeOut("missing.txt", missing.join("\n"));
  console.log(
    `${made.length} made, ${made.filter((m) => m.hue !== null).length} with a hue, ${missing.length} missing`,
  );
}

/**
 * One bulk put a content type: the covers, then each format's sizes under the key the image route keeps them at
 * (site-runtime image-respond.mjs: the stored path, the width, the format unless WebP, the route's quality, and the
 * cover's R2 ETag, which for a single put is the file's MD5 in quotes).
 */
function upload() {
  const made = report<Made[]>("made.json");
  const put = (
    bucket: string,
    type: string,
    name: string,
    pairs: { key: string; file: string }[],
  ) =>
    console.log(
      wrangler([
        "r2",
        "bulk",
        "put",
        bucket,
        "--remote",
        "--content-type",
        type,
        "--filename",
        writeOut(name, JSON.stringify(pairs)),
      ]),
    );
  put(
    "foxing-covers",
    "image/jpeg",
    "put-covers.json",
    made.map(({ slug }) => ({
      key: `art/${slug}.jpg`,
      file: resolve(OUT, `covers/art/${slug}.jpg`),
    })),
  );
  const etag = (slug: string) =>
    encodeURIComponent(
      `"${createHash("md5")
        .update(readFileSync(resolve(OUT, `covers/art/${slug}.jpg`)))
        .digest("hex")}"`,
    );
  for (const format of FORMATS)
    put(
      "foxing-epubs",
      `image/${format}`,
      `put-${format}.json`,
      made.flatMap(({ slug }) =>
        WIDTHS.map((width) => ({
          key: `sizes/media/covers/art/${slug}.jpg?w=${width}${format === "avif" ? "&f=avif" : ""}&__q=85&__v=${etag(slug)}`,
          file: resolve(OUT, `sizes/${format}/${width}/${slug}`),
        })),
      ),
    );
}

function sql() {
  const old = new Map(report<Work[]>("work.json").map((book) => [book.slug, book.cover_url]));
  const made = report<Made[]>("made.json");
  const quote = (value: string | null) =>
    value === null ? "NULL" : `'${value.replaceAll("'", "''")}'`;
  writeOut(
    "apply.sql",
    made
      .map(
        ({ slug, hue }) =>
          `UPDATE books SET cover_url = ${quote(`${COVER_ORIGIN}/art/${slug}.jpg`)}, cover_hue = ${hue ?? "NULL"} WHERE slug = ${quote(slug)};`,
      )
      .join("\n"),
  );
  writeOut(
    "undo.sql",
    made
      .map(
        ({ slug }) =>
          `UPDATE books SET cover_url = ${quote(old.get(slug) ?? null)}, cover_hue = NULL WHERE slug = ${quote(slug)};`,
      )
      .join("\n"),
  );
  console.log(`${made.length} books in apply.sql and undo.sql`);
}

const stages: Record<string, () => void | Promise<void>> = { list, make, upload, sql };
const stage = stages[process.argv[2] ?? ""];
if (!stage) {
  console.error(`Stage: ${Object.keys(stages).join(", ")}`);
  process.exit(1);
}
await stage();
