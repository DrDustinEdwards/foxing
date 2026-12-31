import { env } from "cloudflare:test";
import {
  chapterText,
  storedBookReader,
  finishedChapterIds,
  listChapters,
  savedPlace,
  schema,
} from "@foxing/core";
import type { BookChapters, ReaderChapter } from "@foxing/types";
import { and, eq } from "drizzle-orm";
import JSZip from "jszip";
import { beforeEach, describe, expect, it } from "vitest";
import { explodeBuffer } from "./explode-buffer";
import { callApi, seedUser, testApi, uploadBook, db, wipe } from "./test-api";

const api = testApi();
const words = (n: number, w: string) => Array.from({ length: n }, () => w).join(" ");
const page = (body: string) => `<html><head><title>x</title></head><body>${body}</body></html>`;

// A title page, two chapters in one file (the second at an anchor), a chapter running over a second file the contents never names,
// and a last chapter.
async function epub(): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(
    "META-INF/container.xml",
    `<container><rootfiles><rootfile full-path="OEBPS/c.opf"/></rootfiles></container>`,
  );
  const files = ["t", "c1", "c3", "c3b", "c4"];
  zip.file(
    "OEBPS/c.opf",
    `<package><metadata><dc:title>Four Chapters</dc:title><dc:creator>A. Writer</dc:creator><dc:language>en</dc:language><dc:identifier>x</dc:identifier></metadata>
     <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
     ${files.map((f) => `<item id="${f}" href="${f}.xhtml" media-type="application/xhtml+xml"/>`).join("")}</manifest>
     <spine>${files.map((f) => `<itemref idref="${f}"/>`).join("")}</spine></package>`,
  );
  zip.file(
    "OEBPS/nav.xhtml",
    `<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>
       <li><a href="t.xhtml">Title Page</a></li>
       <li><a href="c1.xhtml">Chapter 1</a></li>
       <li><a href="c1.xhtml#two">Chapter 2</a></li>
       <li><a href="c3.xhtml">Chapter 3</a></li>
       <li><a href="c4.xhtml">Chapter 4</a></li>
     </ol></nav></body></html>`,
  );
  zip.file("OEBPS/t.xhtml", page("<h1>Four Chapters</h1>"));
  zip.file(
    "OEBPS/c1.xhtml",
    page(`<p>${words(100, "one")}</p><h2 id="two">Chapter 2</h2><p>${words(100, "two")}</p>`),
  );
  zip.file("OEBPS/c3.xhtml", page(`<p>${words(300, "three")}</p>`));
  zip.file("OEBPS/c3b.xhtml", page(`<p>${words(100, "more")}</p>`));
  zip.file("OEBPS/c4.xhtml", page(`<p>${words(100, "four")}</p>`));
  return zip.generateAsync({ type: "arraybuffer" });
}

const at = (href: string, progression: number) => ({
  href,
  type: "application/xhtml+xml",
  locations: { progression, totalProgression: 0.5, position: 3 },
});

let bookId: string;
let slug: string;
let ids: Record<string, string>;
/** The same book uploaded by ch-jumper: an upload is its uploader's alone. */
let jumpBookId: string;
let jumpIds: Record<string, string>;

const save = async (user: string, href: string, progression: number) => {
  const [book, titles] = user === "ch-jumper" ? [jumpBookId, jumpIds] : [bookId, ids];
  const res = await callApi(api, `/books/${book}/progress`, {
    method: "PUT",
    user,
    body: { locator: at(href, progression), progressPct: 10 },
  });
  expect(res.status).toBe(200);
  const { chapters } = (await res.json()) as { chapters: ReaderChapter[] };
  const title = (id: string) => Object.keys(titles).find((t) => titles[t] === id);
  return {
    reached: chapters
      .filter((c) => c.reachedAt)
      .map((c) => title(c.chapterId))
      .sort(),
    finished: chapters
      .filter((c) => c.finishedAt)
      .map((c) => title(c.chapterId))
      .sort(),
  };
};

// Every test starts from the same two uploads and nothing else.
beforeEach(async () => {
  await wipe();
  for (const id of ["ch-owner", "ch-other", "ch-jumper", "ch-lister"]) await seedUser(id);
  ({ bookId, slug } = await uploadBook("ch-owner", await epub()));
  ids = Object.fromEntries((await listChapters(db(), bookId)).map((c) => [c.title, c.id]));
  ({ bookId: jumpBookId } = await uploadBook("ch-jumper", await epub()));
  jumpIds = Object.fromEntries((await listChapters(db(), jumpBookId)).map((c) => [c.title, c.id]));
});

describe("a book's chapters", () => {
  it("are filled from the contents at upload, with anchors and the pieces each covers", async () => {
    const rows = await listChapters(db(), bookId);
    expect(rows.map((c) => [c.title, c.href, c.fragment, c.isBody])).toEqual([
      ["Title Page", "OEBPS/t.xhtml", null, false],
      ["Chapter 1", "OEBPS/c1.xhtml", null, true],
      ["Chapter 2", "OEBPS/c1.xhtml", "two", true],
      ["Chapter 3", "OEBPS/c3.xhtml", null, true],
      ["Chapter 4", "OEBPS/c4.xhtml", null, true],
    ]);
    expect(rows[2].startProgression).toBeGreaterThan(0.45);
    expect(rows[2].startProgression).toBeLessThan(0.5);
    expect(rows[3].spans?.map((s) => s.href)).toEqual(["OEBPS/c3.xhtml", "OEBPS/c3b.xhtml"]);
  });

  it("are listed for the owner of an upload and for nobody else", async () => {
    const mine = await callApi(api, `/books/${bookId}/chapters`, { user: "ch-owner" });
    const list = (await mine.json()) as BookChapters;
    expect(list.canEdit).toBe(true);
    expect(list.drawTitles).toBe(false);
    expect(list.chapters).toHaveLength(5);
    expect(list.chapters[2]).toMatchObject({
      title: "Chapter 2",
      fragment: "two",
      status: "ready",
    });
    // 100 words of text is about a minute or less; 400 words over two files is about two.
    expect(list.chapters[2].minutes).toBe(1);
    expect(list.chapters[3].minutes).toBe(2);
    expect((await callApi(api, `/books/${bookId}/chapters`, { user: "ch-other" })).status).toBe(
      404,
    );
    expect((await callApi(api, `/books/${bookId}/chapters`)).status).toBe(404);
  });

  it("gives a chapter's text exactly, and up to a saved place", async () => {
    const rows = await listChapters(db(), bookId);
    expect(await chapterText(storedBookReader(env.MEDIA, slug), rows[1])).toBe(words(100, "one"));
    expect(await chapterText(storedBookReader(env.MEDIA, slug), rows[2])).toBe(
      `Chapter 2 ${words(100, "two")}`,
    );
    expect(await chapterText(storedBookReader(env.MEDIA, slug), rows[3])).toBe(
      `${words(300, "three")} ${words(100, "more")}`,
    );
    const half = await chapterText(storedBookReader(env.MEDIA, slug), rows[3], {
      upTo: { href: "OEBPS/c3.xhtml", progression: 0.5 },
    });
    expect(half.split(" ").length).toBeGreaterThan(145);
    expect(half.split(" ").length).toBeLessThan(155);
  });
});

describe("a saved position", () => {
  it("reaches its chapter, and finishes one when the reader moves on or gets 95 percent through", async () => {
    expect(await save("ch-owner", "OEBPS/c1.xhtml", 0.1)).toEqual({
      reached: ["Chapter 1"],
      finished: [],
    });
    // Moving on into the next chapter finishes the one before.
    expect(await save("ch-owner", "OEBPS/c1.xhtml", 0.6)).toEqual({
      reached: ["Chapter 1", "Chapter 2"],
      finished: ["Chapter 1"],
    });
    // Chapter 3 is 300 words in one file and 100 in the next: the end of the first file is three quarters through.
    expect(await save("ch-owner", "OEBPS/c3.xhtml", 1)).toMatchObject({ finished: ["Chapter 2"] });
    expect(await save("ch-owner", "OEBPS/c3b.xhtml", 0.5)).toEqual({
      reached: ["Chapter 3"],
      finished: [],
    });
    expect(await save("ch-owner", "OEBPS/c3b.xhtml", 0.9)).toEqual({
      reached: ["Chapter 3"],
      finished: ["Chapter 3"],
    });
    expect(await savedPlace(db(), "ch-owner", bookId)).toMatchObject({
      chapter: { title: "Chapter 3" },
      href: "OEBPS/c3b.xhtml",
      progression: 0.9,
    });
    expect(await finishedChapterIds(db(), "ch-owner", bookId)).toEqual(
      new Set([ids["Chapter 1"], ids["Chapter 2"], ids["Chapter 3"]]),
    );
  });

  it("finishes nothing a jump passes over, and keeps the first times", async () => {
    // The phone names the file percent-encoded with a leading slash.
    expect(await save("ch-jumper", "/OEBPS/%631.xhtml", 0)).toEqual({
      reached: ["Chapter 1"],
      finished: [],
    });
    expect(await save("ch-jumper", "OEBPS/c4.xhtml", 0.2)).toEqual({
      reached: ["Chapter 4"],
      finished: [],
    });
    const first = await db()
      .select()
      .from(schema.readerChapters)
      .where(eq(schema.readerChapters.userId, "ch-jumper"));
    expect(await save("ch-jumper", "OEBPS/c1.xhtml", 0.2)).toEqual({
      reached: ["Chapter 1"],
      finished: [],
    });
    const again = await db()
      .select()
      .from(schema.readerChapters)
      .where(eq(schema.readerChapters.userId, "ch-jumper"));
    expect(again).toEqual(first);
    expect(await finishedChapterIds(db(), "ch-jumper", jumpBookId)).toEqual(new Set());
  });
});

describe("Done with this chapter", () => {
  const done = (user: string, chapterId: string, body?: unknown, book = bookId) =>
    callApi(api, `/books/${book}/chapters/${chapterId}/finished`, { method: "PUT", user, body });

  it("finishes the chapter, and the earlier ones only when asked", async () => {
    const four = jumpIds["Chapter 4"];
    const one = (await (await done("ch-jumper", four, undefined, jumpBookId)).json()) as {
      chapters: ReaderChapter[];
      finished: string[];
    };
    expect(one.chapters.map((c) => c.chapterId)).toEqual([four]);
    expect(one.finished).toEqual([four]);
    expect(await finishedChapterIds(db(), "ch-jumper", jumpBookId)).toEqual(new Set([four]));
    // The book's own list says it too, for the screens that draw the chapters.
    const list = await callApi(api, `/books/${jumpBookId}/chapters`, { user: "ch-jumper" });
    expect(await list.json()).toMatchObject({ finished: [four] });
    await done("ch-jumper", four, { includeEarlier: true }, jumpBookId);
    expect(await finishedChapterIds(db(), "ch-jumper", jumpBookId)).toEqual(
      new Set(Object.values(jumpIds)),
    );
  });

  it("is refused for a book the reader may not open", async () => {
    expect((await done("ch-other", ids["Chapter 1"])).status).toBe(404);
    expect(
      (
        await callApi(api, `/books/${bookId}/chapters/nope/finished`, {
          method: "PUT",
          user: "ch-owner",
        })
      ).status,
    ).toBe(404);
  });

  it("arrives from an offline phone through sync, the earliest time winning, and is never deleted", async () => {
    // A time from before the book was here is a wrong clock's; this book has been here all along.
    await db()
      .update(schema.books)
      .set({ createdAt: new Date(0) })
      .where(eq(schema.books.id, bookId));
    const push = (finishedAt: number, verb = "create", user = "ch-owner") =>
      callApi(api, "/sync", {
        method: "POST",
        user,
        body: {
          ops: [
            {
              id: "op1",
              resource: "reader_chapter",
              verb,
              clientTs: Date.now(),
              payload: {
                bookId,
                chapterId: ids["Chapter 1"],
                reachedAt: finishedAt - 5,
                finishedAt,
              },
            },
          ],
        },
      });
    const res = (await (await push(2000)).json()) as { results: { status: string }[] };
    expect(res.results[0].status).toBe("applied");
    await push(1000);
    await push(3000);
    const gone = (await (await push(3000, "delete")).json()) as { results: { status: string }[] };
    expect(gone.results[0].status).toBe("skipped");
    const [row] = await db()
      .select()
      .from(schema.readerChapters)
      .where(
        and(
          eq(schema.readerChapters.userId, "ch-owner"),
          eq(schema.readerChapters.chapterId, ids["Chapter 1"]),
        ),
      );
    expect([row.reachedAt?.getTime(), row.finishedAt?.getTime()]).toEqual([995, 1000]);
    // Somebody else's upload takes no record: not from sync, and not from a saved position.
    const other = (await (await push(1000, "create", "ch-other")).json()) as {
      results: { status: string }[];
    };
    expect(other.results[0].status).not.toBe("applied");
    const saved = await callApi(api, `/books/${bookId}/progress`, {
      method: "PUT",
      user: "ch-other",
      body: { locator: at("OEBPS/c1.xhtml", 0.5), progressPct: 10 },
    });
    expect(saved.status).toBe(404);
    expect(
      await db()
        .select()
        .from(schema.readerChapters)
        .where(eq(schema.readerChapters.userId, "ch-other")),
    ).toEqual([]);
  });
});

describe("the book as one file", () => {
  it("is an EPUB of the stored, cleaned files, for the owner only, answering 304 to its own ETag", async () => {
    const res = await callApi(api, `/books/${bookId}/file`, { user: "ch-owner" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/epub+zip");
    const zip = await JSZip.loadAsync(await res.arrayBuffer(), { checkCRC32: true });
    expect(Object.keys(zip.files)[0]).toBe("mimetype");
    expect(Object.keys(zip.files)).toContain("META-INF/container.xml");
    expect(Object.keys(zip.files)).not.toContain("manifest.json");
    const stored = await (await env.MEDIA.get(`reader/${slug}/OEBPS/c3.xhtml`))!.text();
    expect(await zip.file("OEBPS/c3.xhtml")!.async("string")).toBe(stored);
    // The same file opens as the book it was: its own chapters come out of it again.
    const again = await explodeBuffer(await zip.generateAsync({ type: "arraybuffer" }));
    expect(again.manifest.toc.map((t) => t.href)).toContain("OEBPS/c1.xhtml#two");

    const etag = res.headers.get("etag")!;
    const cached = await api.fetch(
      new Request(`https://test.local/books/${bookId}/file`, {
        headers: { "x-test-user": "ch-owner", "if-none-match": etag },
      }),
      env as never,
    );
    expect(cached.status).toBe(304);
    expect((await callApi(api, `/books/${bookId}/file`, { user: "ch-other" })).status).toBe(404);
    expect((await callApi(api, `/books/${bookId}/file`)).status).toBe(401);
  });
});

describe("a catalog book", () => {
  beforeEach(async () => {
    const { files } = await explodeBuffer(await epub());
    for (const [path, bytes] of files) await env.MEDIA.put(`reader/cat-one/${path}`, bytes);
    const book = {
      author: "A",
      source: "standard_ebooks",
      sourceType: "catalog",
      language: "en",
      epubUrl: "https://example.com/x.epub",
    };
    await db()
      .insert(schema.books)
      .values([
        { ...book, title: "Stored", slug: "cat-one" },
        { ...book, title: "No files", slug: "cat-zzz-missing" },
      ]);
  });

  it("gets its chapters from the stored files the first time anyone asks", async () => {
    const asked = async (slug: string) =>
      ((await (await callApi(api, `/books/${slug}/chapters`)).json()) as BookChapters).chapters;
    const first = await asked("cat-one");
    expect(first).toHaveLength(5);
    expect((await asked("cat-one")).map((c) => c.id)).toEqual(first.map((c) => c.id));
    // Its files are not stored: it has no chapters yet, and the page still answers.
    expect(await asked("cat-zzz-missing")).toEqual([]);
  });
});

describe("a listing", () => {
  const titles = (l: BookChapters) => l.chapters.map((c) => c.title);
  let listing: BookChapters & { book: { id: string } };

  beforeEach(async () => {
    const res = await callApi(api, "/listings", {
      method: "POST",
      user: "ch-lister",
      body: {
        title: "The Overstory",
        author: "Richard Powers",
        chapters: [{ title: "Roots" }, { title: "Trunk" }, { title: "Crown" }],
      },
    });
    expect(res.status).toBe(201);
    listing = await res.json();
  });

  it("is a book with a typed chapter list and no text, found by title", async () => {
    expect(titles(listing)).toEqual(["Roots", "Trunk", "Crown"]);
    expect(listing.chapters[0]).toMatchObject({ href: null, fragment: null, status: "ready" });

    const found = (await (
      await callApi(api, "/listings?q=overst", { user: "ch-other" })
    ).json()) as {
      listings: { book: { id: string }; chapterCount: number; addedBy: { id: string } | null }[];
    };
    expect(found.listings).toMatchObject([
      { book: { id: listing.book.id }, chapterCount: 3, addedBy: { id: "ch-lister" } },
    ]);
    expect((await callApi(api, "/listings?q=overst")).status).toBe(401);
  });

  const put = (user: string, chapters: unknown[], remove?: string) =>
    callApi(api, `/books/${listing.book.id}/chapters`, {
      method: "PUT",
      user,
      body: { chapters, remove },
    });

  it("is edited only by whoever typed it", async () => {
    const [roots, trunk, crown] = listing.chapters;
    expect((await put("ch-other", [])).status).toBe(403);
    const edited = (await (
      await put(
        "ch-lister",
        [
          { id: crown.id, title: "Crown" },
          { id: roots.id, title: "Roots, renamed" },
          { title: "Seeds" },
        ],
        trunk.id,
      )
    ).json()) as BookChapters;
    expect(titles(edited)).toEqual(["Crown", "Roots, renamed", "Seeds"]);
    expect(edited.chapters.map((c) => c.id).slice(0, 2)).toEqual([crown.id, roots.id]);
    expect(edited.chapters.some((c) => c.id === trunk.id)).toBe(false);
  });

  it("keeps a chapter someone has a record of", async () => {
    const [roots, trunk, crown] = listing.chapters;
    await callApi(api, `/books/${listing.book.id}/chapters/${trunk.id}/finished`, {
      method: "PUT",
      user: "ch-other",
    });
    const refused = await put(
      "ch-lister",
      [
        { id: roots.id, title: "Roots" },
        { id: crown.id, title: "Crown" },
      ],
      trunk.id,
    );
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { code: string }).code).toBe("chapter_in_use");
    expect((await listChapters(db(), listing.book.id)).map((c) => c.title)).toEqual([
      "Roots",
      "Trunk",
      "Crown",
    ]);
    expect(await finishedChapterIds(db(), "ch-other", listing.book.id)).toEqual(
      new Set([trunk.id]),
    );
  });
});
