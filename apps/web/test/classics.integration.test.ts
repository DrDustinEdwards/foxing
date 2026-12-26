import { env } from "cloudflare:test";
import { schema, syncGutenbergTitles, views } from "@foxing/core";
import { UPLOAD_MAX_BYTES } from "@foxing/types";
import { eq } from "drizzle-orm";
import JSZip from "jszip";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runGutenbergTitles } from "../workers/sweeps";
import { callApi, db, json, seedBook, seedUser, testApi } from "./test-api";

const HEAD = "Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves";
const FEED = [
  HEAD,
  `11,Text,2008-06-27,Alice's Adventures in Wonderland,en,"Carroll, Lewis, 1832-1898",Fantasy,PR,`,
  `12,Sound,2008-06-27,Alice read aloud,en,"Carroll, Lewis, 1832-1898",,,`,
  `13,Text,2008-06-27,Alice au pays des merveilles,fr,"Carroll, Lewis, 1832-1898",,,`,
  `158,Text,1994-08-01,"Emma\r\nA Novel",en,"Austen, Jane, 1775-1817; Thomson, Hugh, 1860-1920 [Illustrator]",,PR,`,
  `1342,Text,1998-06-01,Pride and Prejudice,en,"Austen, Jane, 1775-1817",,PR,`,
  `8086,Text,2005-05-01,Down and Out in the Magic Kingdom,en,"Doctorow, Cory, 1971-",,PS,`,
];

/** The mirror's index: a C after a number marks a book still in copyright. */
const INDEX = [
  "TITLE and AUTHOR                                                     EBOOK NO.",
  "Alice au pays des merveilles, by Lewis Carroll                              13",
  "Down and Out in the Magic Kingdom, by Cory Doctorow                       8086C",
];

/** The mirror's answers: the feed's lines gzipped, as the file is, and the index as plain text. */
const feed = (lines: string[]) =>
  (async (url: string) =>
    url.endsWith("GUTINDEX.ALL")
      ? new Response(INDEX.join("\r\n"))
      : new Response(
          new Blob([lines.join("\r\n")]).stream().pipeThrough(new CompressionStream("gzip")),
        )) as unknown as typeof fetch;

const titles = () =>
  env.DB.prepare("SELECT rowid AS id, title, author FROM gutenberg_titles ORDER BY rowid").all();

/** A one-page EPUB that says this of its rights. */
async function epub(rights: string) {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip");
  zip.file(
    "META-INF/container.xml",
    `<container><rootfiles><rootfile full-path="b.opf"/></rootfiles></container>`,
  );
  zip.file(
    "b.opf",
    `<package><metadata><dc:title>Emma</dc:title><dc:creator>Jane Austen</dc:creator><dc:language>en</dc:language><dc:rights>${rights}</dc:rights></metadata>
     <manifest><item id="t" href="t.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="t"/></spine></package>`,
  );
  zip.file(
    "t.xhtml",
    "<html><body><p>Emma Woodhouse, handsome, clever, and rich.</p></body></html>",
  );
  return (await zip.generateAsync({ type: "uint8array" })) as Uint8Array<ArrayBuffer>;
}

describe("Project Gutenberg's classics", () => {
  beforeAll(async () => {
    await seedUser("classic-reader");
    // The catalog holds Pride and Prejudice already.
    await seedBook("pride", { title: "Pride and Prejudice", gutenbergId: 1342 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the feed's English texts in the public domain, and on the next run only the new ones", async () => {
    expect(await syncGutenbergTitles(db(), feed(FEED))).toEqual({ added: 3 });
    expect((await titles()).results).toEqual([
      { id: 11, title: "Alice's Adventures in Wonderland", author: "Lewis Carroll" },
      { id: 158, title: "Emma: A Novel", author: "Jane Austen" },
      { id: 1342, title: "Pride and Prejudice", author: "Jane Austen" },
    ]);

    // A book the index has come to mark as in copyright is taken back out.
    await env.DB.prepare(
      "INSERT INTO gutenberg_titles(rowid, title, author) VALUES (8086, 'Down and Out in the Magic Kingdom', 'Cory Doctorow')",
    ).run();
    const next = [...FEED, `8087,Text,2005-05-02,Moby Dick,en,"Melville, Herman, 1819-1891",,,`];
    expect(await syncGutenbergTitles(db(), feed(next))).toEqual({ added: 1 });
    expect((await titles()).results.map((t) => t.id)).toEqual([11, 158, 1342, 8087]);
    await expect(
      syncGutenbergTitles(db(), (async () => new Response("no", { status: 503 })) as never),
    ).rejects.toThrow("503");
  });

  it("reads the feed again only when a week has passed or the titles are gone", async () => {
    const asked = vi.fn(feed(FEED));
    vi.stubGlobal("fetch", asked);
    const ran = (at: number | null) =>
      env.DB.prepare(
        "INSERT OR REPLACE INTO cron_runs (name, every_minutes, last_ok_at) VALUES ('gutenberg-titles', 10080, ?)",
      )
        .bind(at)
        .run();
    const now = Date.UTC(2026, 11, 26, 9);
    const DAY = 86_400_000;

    await ran(now - 6 * DAY);
    expect(typeof (await runGutenbergTitles(env as never, now))).toBe("symbol");
    expect(asked).not.toHaveBeenCalled();
    await ran(now - 7 * DAY + 60_000); // last week's run ended a minute into the hour
    expect(await runGutenbergTitles(env as never, now)).toEqual({ added: 0 });
    await ran(null); // a first run that failed
    expect(await runGutenbergTitles(env as never, now)).toEqual({ added: 0 });
    expect(asked).toHaveBeenCalledTimes(4); // the index and the feed, twice
  });

  it("offers in search only the classics the catalog does not hold", async () => {
    const found = async (q: string) => (await views.search(db(), q, {})).classics;
    expect(await found("jane austen")).toEqual([
      { id: 158, title: "Emma: A Novel", author: "Jane Austen" },
    ]);
    expect(await found("pride prejudice")).toEqual([]);
    expect((await found("alice")).map((c) => c.id)).toEqual([11]);
    expect(await found("")).toEqual([]);

    const page = await json<{ classics: unknown[] }>(callApi(testApi(), "/search?q=emma"));
    expect(page.classics).toHaveLength(1);
  });

  describe("added to a reader's library", () => {
    const add = (id: number | string, user?: string) =>
      callApi(testApi(), `/uploads/classic/${id}`, { method: "POST", user });
    const mine = () =>
      db().select().from(schema.books).where(eq(schema.books.addedBy, "classic-reader"));
    const mirror = (bytes: Uint8Array<ArrayBuffer>, length = bytes.length) => {
      const asked = vi.fn(
        async (_url: string, _init?: RequestInit) =>
          new Response(bytes, { headers: { "Content-Length": String(length) } }),
      );
      vi.stubGlobal("fetch", asked);
      return asked;
    };

    it("fetches the book from the mirror and keeps it as that reader's own upload, once", async () => {
      const bytes = await epub("Public domain in the USA.");
      const asked = mirror(bytes);

      const res = await add(158, "classic-reader");
      expect(res.status).toBe(202);
      const [url, init] = asked.mock.calls[0];
      expect(url).toBe("https://gutenberg.pglaf.org/cache/epub/158/pg158-images-3.epub");
      expect(new Headers(init?.headers).get("User-Agent")).toContain("https://foxing.app");

      const [book] = await mine();
      expect(book).toMatchObject({
        title: "Emma",
        author: "Jane Austen",
        sourceType: "upload",
        gutenbergId: 158,
        fileStatus: "ready",
      });
      // The file is kept byte for byte, its license pages with it.
      const kept = await env.MEDIA.get(`reader/${book.slug}/book.epub`);
      expect(new Uint8Array(await kept!.arrayBuffer())).toEqual(bytes);
      // A reader's own copy does not hide the classic from anyone's search.
      expect((await views.search(db(), "emma", {})).classics).toHaveLength(1);

      expect((await add(158, "classic-reader")).status).toBe(409);
      expect(asked).toHaveBeenCalledTimes(1);
      expect(await mine()).toHaveLength(1);
    });

    it("refuses a signed-out reader, a number the list does not hold, and a file that is too big", async () => {
      const asked = mirror(new Uint8Array(10), UPLOAD_MAX_BYTES + 1);
      expect((await add(11)).status).toBe(401);
      for (const id of [99, 12, 13, "11.5", "https%3A%2F%2Fexample.com%2Fa.epub"])
        expect((await add(id, "classic-reader")).status).toBe(404);
      expect(asked).not.toHaveBeenCalled();

      const big = await add(11, "classic-reader");
      expect(big.status).toBe(422);
      expect((await json<{ detail: string }>(big)).detail).toContain("40 MB");
      vi.stubGlobal("fetch", async () => new Response("gone", { status: 404 }));
      expect((await add(11, "classic-reader")).status).toBe(404);
      expect(await mine()).toHaveLength(1);
    });

    it("refuses a book whose own file says it is still in copyright, and keeps none of it", async () => {
      mirror(await epub("Copyrighted. Read the copyright notice inside this book for details."));
      expect((await add(11, "classic-reader")).status).toBe(202);
      const book = (await mine()).find((b) => b.gutenbergId === 11);
      expect(book).toMatchObject({
        fileStatus: "failed",
        fileProblem: "That book is still in copyright, so Foxing cannot add it.",
      });
      expect((await env.MEDIA.list({ prefix: `reader/${book!.slug}/` })).objects).toEqual([]);
    });
  });
});
