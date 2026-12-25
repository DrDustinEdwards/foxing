import { env } from "cloudflare:test";
import { canOpenBookFile, releasesDomain, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import JSZip from "jszip";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, fetchApi, seedUser, testApi, db, DAY, wipe } from "./test-api";

// Writer releases against local D1 and R2: the book and its stated rights, chapter intake (typed, Word, EPUB), who may read
// unopened text, the compiled EPUB, and delete against withdraw.

const api = testApi();
const call = (path: string, init: Parameters<typeof callApi>[2] = {}) => callApi(api, path, init);
const raw = (path: string, user: string, body: Uint8Array, type: string) =>
  fetchApi(
    api,
    new Request(`https://test.local${path}`, {
      method: "POST",
      headers: { "content-type": type, "x-test-user": user },
      body: new Blob([body as Uint8Array<ArrayBuffer>]),
    }),
  );

const RIGHTS = { basis: "own_work", statement: "I wrote this book and hold all rights to it." };
const NEW = { title: "The Salt Road", language: "en", aiAllowed: false, rights: RIGHTS };
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

async function release(user = "writer", body: Record<string, unknown> = NEW) {
  const res = await call("/releases", { method: "POST", user, body });
  expect(res.status).toBe(201);
  return ((await res.json()) as { release: { book: { id: string; slug: string } } }).release.book;
}

async function chapter(bookId: string, body: Record<string, unknown>, user = "writer") {
  const res = await call(`/releases/${bookId}/chapters`, { method: "POST", user, body });
  return {
    res,
    chapter: res.ok
      ? (
          (await res.clone().json()) as {
            chapter: { id: string; contentVersion: number; status: string };
          }
        ).chapter
      : null,
  };
}

/** A published read of the book, led by its writer, with one reader seated. */
async function read(bookId: string, chapters: { id: string; opensAt: Date | null }[]) {
  await db().insert(schema.clubs).values({
    id: "read1",
    name: "The Salt Road, weekly",
    slug: "salt-road",
    creatorId: "writer",
    currentBookId: bookId,
    publishedAt: new Date(),
  });
  await db()
    .insert(schema.clubMembers)
    .values([
      { clubId: "read1", userId: "writer", role: "owner", status: "active" },
      { clubId: "read1", userId: "reader", role: "member", status: "active" },
      { clubId: "read1", userId: "helper", role: "moderator", status: "active" },
    ]);
  await db()
    .insert(schema.readChapters)
    .values(
      chapters.map((c, i) => ({
        clubId: "read1",
        chapterId: c.id,
        position: i + 1,
        opensAt: c.opensAt,
      })),
    );
}

/** A ready chapter that a published read has already opened. */
async function openedChapter(bookId: string) {
  const { chapter: made } = await chapter(bookId, {
    title: "One",
    format: "markdown",
    content: "Text.",
    status: "ready",
  });
  await read(bookId, [{ id: made!.id, opensAt: new Date(Date.now() - 1000) }]);
  return made;
}

async function epub(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  );
  zip.file(
    "OPS/book.opf",
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x</dc:identifier><dc:title>Imported</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="p" href="img/p.png" media-type="image/png"/></manifest><spine><itemref idref="a"/></spine></package>`,
  );
  zip.file(
    "OPS/nav.xhtml",
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml#one">One</a></li><li><a href="a.xhtml#two">Two</a></li></ol></nav></body></html>`,
  );
  zip.file(
    "OPS/a.xhtml",
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>A</title></head><body><h2 id="one">One</h2><p>The first chapter of the book has enough words in it to count as a real chapter for anyone reading. <img src="img/p.png" alt="p"/></p><h2 id="two">Two</h2><p>The second chapter also has words, and a <script>alert(1)</script> script that must go.</p></body></html>`,
  );
  zip.file("OPS/img/p.png", new Uint8Array([137, 80, 78, 71]));
  return zip.generateAsync({ type: "uint8array" });
}

async function docx(text: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    "word/document.xml",
    `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
  );
  return zip.generateAsync({ type: "uint8array" });
}

beforeEach(async () => {
  await wipe();
  const kept = await env.MEDIA.list({ prefix: "reader/" });
  if (kept.objects.length) await env.MEDIA.delete(kept.objects.map((o) => o.key));
  await seedUser("writer", "free", { displayName: "Ada Writer" });
  await seedUser("reader");
  await seedUser("helper");
  await seedUser("stranger");
});

describe("a release and its rights", () => {
  it("is made with a stated rights basis and takes the writer's profile name", async () => {
    const book = await release();
    expect(book.slug).toMatch(/^r_[a-z0-9]{14}$/);
    const page = (await (await call(`/releases/${book.id}`, { user: "writer" })).json()) as {
      release: {
        book: { author: string };
        rights: { basis: string; statedAt: number };
        aiAllowed: boolean;
      };
    };
    expect(page.release.book.author).toBe("Ada Writer");
    expect(page.release.rights.basis).toBe("own_work");
    expect(page.release.aiAllowed).toBe(false);
    const [row] = await db().select().from(schema.books).where(eq(schema.books.id, book.id));
    expect(row.sourceType).toBe("release");
    expect(row.epubUrl).toBeNull();
  });

  it("is refused without a rights statement, and signed out", async () => {
    const { rights: _rights, ...bare } = NEW;
    expect((await call("/releases", { method: "POST", user: "writer", body: bare })).status).toBe(
      422,
    );
    expect((await call("/releases", { method: "POST", body: NEW })).status).toBe(401);
  });

  it("is nobody else's to see, change, fill or remove", async () => {
    const book = await release();
    for (const [path, method, body] of [
      [`/releases/${book.id}`, "GET", undefined],
      [`/releases/${book.id}`, "PATCH", { title: "Mine now" }],
      [
        `/releases/${book.id}/chapters`,
        "POST",
        { title: "x", format: "markdown", content: "x", status: "ready" },
      ],
      [`/releases/${book.id}/epub`, "GET", undefined],
      [`/releases/${book.id}`, "DELETE", undefined],
    ] as const)
      expect(
        (await call(path, { method, user: "stranger", body })).status,
        `${method} ${path}`,
      ).toBe(404);
    expect(
      ((await (await call("/releases", { user: "stranger" })).json()) as { releases: unknown[] })
        .releases,
    ).toEqual([]);
  });

  it("records who restated the rights and when", async () => {
    const book = await release();
    const past = new Date(Date.now() - DAY);
    await db().update(schema.bookRights).set({ statedAt: past });
    const res = await call(`/releases/${book.id}`, {
      method: "PATCH",
      user: "writer",
      body: {
        rights: { basis: "licensed", statement: "Licensed from the estate, letter of 2026-01-04." },
      },
    });
    expect(res.status).toBe(200);
    const [after] = await db().select().from(schema.bookRights);
    expect(after.basis).toBe("licensed");
    expect(after.statedBy).toBe("writer");
    expect(after.statedAt.getTime()).toBeGreaterThan(past.getTime());
  });
});

describe("a release outside its writer's pages", () => {
  it("is in the writer's account export, with its rights and chapter list", async () => {
    const book = await release();
    await chapter(book.id, { title: "One", format: "markdown", content: "Text.", status: "ready" });
    const { data: out } = (await (await call("/account/export", { user: "writer" })).json()) as {
      data: {
        releases: { title: string; rights: { basis: string }; chapters: { title: string }[] }[];
      };
    };
    expect(out.releases).toMatchObject([
      {
        title: "The Salt Road",
        rights: { basis: "own_work" },
        chapters: [{ title: "One", status: "ready" }],
      },
    ]);
  });

  it("never shows in the catalog: search, suggestions or the book's public page", async () => {
    const book = await release("writer", { ...NEW, title: "Zyxwvut Unfindable" });
    for (const [path, status] of [
      ["/search?q=Zyxwvut", 200],
      ["/search/suggest?q=Zyxw", 200],
      ["/books?q=Zyxwvut", 200],
      [`/books/${book.slug}`, 404],
      [`/books/${book.id}`, 404],
    ] as const) {
      const res = await call(path, { user: "stranger" });
      expect(res.status, path).toBe(status);
      expect(await res.text(), path).not.toContain("Unfindable");
    }
  });
});

describe("chapter intake", () => {
  it("stores a typed chapter as one cleaned file and lists it", async () => {
    const book = await release();
    const { chapter: made } = await chapter(book.id, {
      title: "One",
      format: "markdown",
      content: "It was *late*.\n\n<script>alert(1)</script>\n\nShe left.",
      status: "ready",
    });
    const file = await env.MEDIA.get(`reader/${book.slug}/ch-${made!.id}.xhtml`);
    const text = await file!.text();
    expect(text).toContain("<em>late</em>");
    expect(text).not.toContain("script");
    const [row] = await db().select().from(schema.bookChapters);
    expect(row).toMatchObject({
      href: `ch-${made!.id}.xhtml`,
      status: "ready",
      position: 1,
      contentVersion: 1,
    });
    expect(row.readyAt).not.toBeNull();
    const shown = (await (
      await call(`/releases/${book.id}/chapters/${made!.id}`, { user: "writer" })
    ).json()) as { html: string };
    expect(shown.html).toContain("She left.");
  });

  it("refuses a picture linked from another site", async () => {
    const book = await release();
    const { res } = await chapter(book.id, {
      title: "One",
      format: "html",
      content: `<p>Hi</p><img src="https://tracker.example/p.png" alt="">`,
      status: "draft",
    });
    expect(res.status).toBe(422);
    expect(await db().select().from(schema.bookChapters)).toEqual([]);
  });

  it("takes a Word file as the body", async () => {
    const book = await release();
    const res = await raw(
      `/releases/${book.id}/chapters?title=From%20Word&status=draft`,
      "writer",
      await docx("Typed in Word."),
      DOCX,
    );
    expect(res.status).toBe(200);
    const { chapter: made } = (await res.json()) as { chapter: { id: string; status: string } };
    expect(made.status).toBe("draft");
    expect(
      await (await env.MEDIA.get(`reader/${book.slug}/ch-${made.id}.xhtml`))!.text(),
    ).toContain("Typed in Word.");
  });

  it("replaces a chapter under the same id, raises its version and places notes again by their words", async () => {
    const book = await release();
    const { chapter: made } = await chapter(book.id, {
      title: "One",
      format: "markdown",
      content: "Alpha beta gamma. The keeper slept.",
      status: "ready",
    });
    const locator = {
      href: `ch-${made!.id}.xhtml`,
      type: "application/xhtml+xml",
      locations: { progression: 0.5, position: 1 },
    };
    await db()
      .insert(schema.annotations)
      .values([
        {
          id: "kept",
          userId: "reader",
          bookId: book.id,
          chapterId: made!.id,
          type: "highlight",
          locator,
          selectedText: "The keeper slept.",
        },
        {
          id: "lost",
          userId: "reader",
          bookId: book.id,
          chapterId: made!.id,
          type: "highlight",
          locator,
          selectedText: "Alpha beta gamma.",
        },
      ]);
    const { chapter: again } = await chapter(book.id, {
      chapterId: made!.id,
      title: "One, revised",
      format: "markdown",
      content: "The keeper slept. Then the bell rang.",
      status: "ready",
    });
    expect(again).toMatchObject({ id: made!.id, contentVersion: 2 });
    const notes = await db().select().from(schema.annotations);
    const kept = notes.find((n) => n.id === "kept")!;
    expect((kept.locator as { locations: { progression: number } }).locations.progression).toBe(0);
    expect(kept.chapterId).toBe(made!.id);
    expect(notes.find((n) => n.id === "lost")!.locator).toBeNull();
    expect(notes.find((n) => n.id === "lost")!.chapterId).toBe(made!.id);
  });

  it("will not take a chapter readers already have back to a draft", async () => {
    const book = await release();
    const made = await openedChapter(book.id);
    const { res } = await chapter(book.id, {
      chapterId: made!.id,
      title: "One",
      format: "markdown",
      content: "Text.",
      status: "draft",
    });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("chapter_in_use");
  });

  it("moves a chapter and removes the one named, its text with it; one unnamed, in a read, or withdrawn stays", async () => {
    const book = await release();
    const ids: string[] = [];
    for (const title of ["One", "Two", "Three"])
      ids.push(
        (await chapter(book.id, { title, format: "markdown", content: title, status: "ready" }))
          .chapter!.id,
      );
    const set = (list: string[], remove?: string) =>
      call(`/books/${book.id}/chapters`, {
        method: "PUT",
        user: "writer",
        body: { chapters: list.map((id) => ({ id, title: id })), remove },
      });
    const stored = () =>
      db().select().from(schema.bookChapters).orderBy(schema.bookChapters.position);
    // Another tab added Three: a list from before it neither moves nor removes a chapter.
    expect((await set([ids[1], ids[0]])).status).toBe(409);
    expect((await set([ids[0]], ids[1])).status).toBe(409);
    expect((await stored()).map((r) => r.id)).toEqual(ids);
    expect((await set([ids[2], ids[0]], ids[1])).status).toBe(200);
    const rows = await stored();
    expect(rows.map((r) => [r.id, r.spans?.length])).toEqual([
      [ids[2], 1],
      [ids[0], 1],
    ]);
    const { objects } = await env.MEDIA.list({ prefix: `reader/${book.slug}/` });
    expect(objects.some((o) => o.key.includes(ids[1]))).toBe(false);
    await read(book.id, [{ id: ids[0], opensAt: null }]);
    const held = await set([ids[2]], ids[0]);
    expect(await held.json()).toMatchObject({ code: "chapter_in_use" });
    // A release's chapter is a file of its own: merging two would leave one's text in no chapter.
    const merge = () =>
      call(`/books/${book.id}/chapters/${ids[2]}/merge`, {
        method: "POST",
        user: "writer",
        body: { intoChapterId: ids[0] },
      });
    expect((await merge()).status).toBe(409);
    await releasesDomain.withdrawReleaseAsAdmin(db(), book.id);
    expect((await set([ids[0]], ids[2])).status).toBe(403);
    expect((await merge()).status).toBe(403);
    expect(await stored()).toHaveLength(2);
  });

  it("shows unopened text to the writer and a co-leader, never to a reader", async () => {
    const book = await release();
    const { chapter: made } = await chapter(book.id, {
      title: "One",
      format: "markdown",
      content: "Secret.",
      status: "draft",
    });
    await read(book.id, [{ id: made!.id, opensAt: null }]);
    const path = `/releases/${book.id}/chapters/${made!.id}`;
    expect((await call(path, { user: "helper" })).status).toBe(200);
    expect((await call(path, { user: "reader" })).status).toBe(404);
    expect((await call(path, { user: "stranger" })).status).toBe(404);
    await releasesDomain.withdrawReleaseAsAdmin(db(), book.id);
    expect((await call(path, { user: "helper" })).status).toBe(404);
  });

  it("splits an imported EPUB at its contents points, pictures kept and scripts gone", async () => {
    const book = await release();
    const res = await raw(
      `/releases/${book.id}/import`,
      "writer",
      await epub(),
      "application/epub+zip",
    );
    expect(res.status).toBe(202);
    const page = (await (await call(`/releases/${book.id}`, { user: "writer" })).json()) as {
      release: { importStatus: string; chapters: { id: string; title: string; status: string }[] };
    };
    expect(page.release.importStatus).toBe("ready");
    expect(page.release.chapters.map((c) => c.title)).toEqual(["One", "Two"]);
    const two = await (await env.MEDIA.get(
      `reader/${book.slug}/ch-${page.release.chapters[1].id}.xhtml`,
    ))!.text();
    expect(two).toContain("second chapter");
    expect(two).not.toContain("first chapter");
    expect(two).not.toContain("alert");
    expect(await env.MEDIA.head(`reader/${book.slug}/res/OPS/img/p.png`)).not.toBeNull();
    expect(await env.MEDIA.head(`reader/${book.slug}/import.epub`)).toBeNull();
    // A second file into a release that has chapters is refused.
    expect(
      (await raw(`/releases/${book.id}/import`, "writer", await epub(), "application/epub+zip"))
        .status,
    ).toBe(409);
  });

  it("tells the writer why a file that is not an EPUB failed, and leaves nothing behind", async () => {
    const book = await release();
    const res = await raw(
      `/releases/${book.id}/import`,
      "writer",
      new Uint8Array([1, 2, 3]),
      "application/epub+zip",
    );
    // Taken, then unpacked after the answer: the release page says how that went.
    expect(res.status).toBe(202);
    const page = (await (await call(`/releases/${book.id}`, { user: "writer" })).json()) as {
      release: { importStatus: string; importProblem: string; chapters: unknown[] };
    };
    expect(page.release).toMatchObject({
      importStatus: "failed",
      importProblem: "That file is not a readable EPUB.",
      chapters: [],
    });
    expect((await env.MEDIA.list({ prefix: `reader/${book.slug}/` })).objects).toEqual([]);
  });
});

describe("the compiled EPUB", () => {
  async function two() {
    const book = await release();
    const { chapter: one } = await chapter(book.id, {
      title: "One",
      format: "markdown",
      content: "First.",
      status: "ready",
    });
    const { chapter: second } = await chapter(book.id, {
      title: "Two",
      format: "markdown",
      content: "Second.",
      status: "ready",
    });
    await chapter(book.id, {
      title: "Three",
      format: "markdown",
      content: "Unfinished.",
      status: "draft",
    });
    return { book, one: one!, second: second! };
  }

  it("holds the ready chapters and the rights statement, under a version that changes when the book does", async () => {
    const { book, one } = await two();
    const res = await call(`/releases/${book.id}/epub`, { user: "writer" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/epub+zip");
    const zip = await JSZip.loadAsync(await res.arrayBuffer());
    const opf = await zip.file("package.opf")!.async("string");
    expect(opf).not.toContain("Foxing Press");
    expect(opf).toContain(RIGHTS.statement);
    expect(Object.keys(zip.files).filter((f) => /ch-.*\.xhtml$/.test(f))).toHaveLength(2);
    expect(zip.file(`ch-${one.id}.xhtml`)).not.toBeNull();

    const etag = res.headers.get("etag")!;
    const again = await api.fetch(
      new Request(`https://test.local/releases/${book.id}/epub`, {
        headers: { "x-test-user": "writer", "if-none-match": etag },
      }),
      env as never,
    );
    expect(again.status).toBe(304);

    await chapter(book.id, {
      chapterId: one.id,
      title: "One",
      format: "markdown",
      content: "First, revised.",
      status: "ready",
    });
    const next = await call(`/releases/${book.id}/epub`, { user: "writer" });
    expect(next.headers.get("etag")).not.toBe(etag);
    await next.arrayBuffer();
  });

  const openEveryChapter = () =>
    db()
      .update(schema.readChapters)
      .set({ opensAt: new Date(Date.now() - 1000) });

  /** The two chapters in a read that has opened the first and not the second. */
  async function halfOpen() {
    const made = await two();
    await read(made.book.id, [
      { id: made.one.id, opensAt: new Date(Date.now() - 1000) },
      { id: made.second.id, opensAt: new Date(Date.now() + DAY) },
    ]);
    return made;
  }

  it("is, in the web reader, a book of the chapters that have opened: their files and a list naming only them", async () => {
    const { book, one, second } = await halfOpen();
    const file = (who: string | null, path: string) => canOpenBookFile(db(), who, book.slug, path);
    const listed = async (who: string | null) => {
      const made = await releasesDomain.releaseIndexFile(
        db(),
        env.MEDIA,
        who,
        book.slug,
        "manifest.json",
      );
      return made && (JSON.parse(made) as { readingOrder: { href: string }[] }).readingOrder;
    };
    expect(await listed("reader")).toEqual([
      expect.objectContaining({ href: `ch-${one.id}.xhtml` }),
    ]);
    expect(await file("reader", `ch-${one.id}.xhtml`)).toBe(true);
    expect(await file("reader", `ch-${second.id}.xhtml`)).toBe(false);
    expect(await listed("writer")).toHaveLength(2);
    expect(await listed("stranger")).toBeNull();
    expect(await file("stranger", `ch-${one.id}.xhtml`)).toBe(false);
    expect(await listed(null)).toBeNull();
  });

  it("is, on the phone, one file of the chapters that have opened, each title drawn by a style and its text untouched", async () => {
    const { book, one } = await halfOpen();
    const phone = (who: string, etag?: string) =>
      api.fetch(
        new Request(`https://test.local/books/${book.id}/file`, {
          headers: { "x-test-user": who, ...(etag ? { "if-none-match": etag } : {}) },
        }),
        env as never,
      );
    const theirs = await phone("reader");
    expect(theirs.status).toBe(200);
    const zip = await JSZip.loadAsync(await theirs.arrayBuffer());
    expect(Object.keys(zip.files).filter((f) => /ch-.*\.xhtml$/.test(f))).toEqual([
      `ch-${one.id}.xhtml`,
    ]);
    // The chapter list names the file by the same path as the packed book, so the phone can open at a chapter.
    const [row] = await db()
      .select()
      .from(schema.bookChapters)
      .where(eq(schema.bookChapters.id, one.id));
    expect(zip.file(row.href!)).not.toBeNull();
    const page = await zip.file(`ch-${one.id}.xhtml`)!.async("string");
    expect(page).toContain(`<style>body::before{content:"One";`);
    expect(page).toContain("<body>\n<p>First.</p>\n</body>");
    const etag = theirs.headers.get("etag")!;
    expect((await phone("reader", etag)).status).toBe(304);
    expect((await phone("stranger")).status).toBe(404);
    const whole = await JSZip.loadAsync(await (await phone("writer")).arrayBuffer());
    expect(Object.keys(whole.files).filter((f) => /ch-.*\.xhtml$/.test(f))).toHaveLength(2);
    // A rename reaches the phone: the file's version changes with the title.
    await db()
      .update(schema.bookChapters)
      .set({ title: "Arrival" })
      .where(eq(schema.bookChapters.id, one.id));
    const renamed = await phone("reader", etag);
    expect(renamed.status).toBe(200);
    expect(renamed.headers.get("etag")).not.toBe(etag);
  });

  it("goes whole to a seat only while every chapter of their read is open", async () => {
    const { book } = await halfOpen();
    expect((await call(`/releases/${book.id}/epub`, { user: "reader" })).status).toBe(404);
    await openEveryChapter();
    expect((await call(`/releases/${book.id}/epub`, { user: "reader" })).status).toBe(200);
    expect((await call(`/releases/${book.id}/epub`, { user: "stranger" })).status).toBe(404);
    // A chapter the writer adds later opens with the last one of the read (the gate's rule); one the read schedules for later closes
    // the whole book until it opens.
    const later = await chapter(book.id, {
      title: "Three",
      format: "markdown",
      content: "More.",
      status: "ready",
    });
    const three = await call(`/releases/${book.id}/epub`, { user: "reader" });
    expect(three.status).toBe(200);
    const held = await JSZip.loadAsync(await three.arrayBuffer());
    expect(Object.keys(held.files)).toContain(`ch-${later.chapter!.id}.xhtml`);
    await db()
      .insert(schema.readChapters)
      .values({
        clubId: "read1",
        chapterId: later.chapter!.id,
        position: 3,
        opensAt: new Date(Date.now() + DAY),
      });
    expect((await call(`/releases/${book.id}/epub`, { user: "reader" })).status).toBe(404);
    await openEveryChapter();
    expect((await call(`/releases/${book.id}/epub`, { user: "reader" })).status).toBe(200);
    await db()
      .update(schema.clubMembers)
      .set({ status: "left" })
      .where(eq(schema.clubMembers.userId, "reader"));
    expect((await call(`/releases/${book.id}/epub`, { user: "reader" })).status).toBe(404);
  });

  it("is closed to seats by an admin's withdrawal", async () => {
    const { book, one, second } = await two();
    await read(
      book.id,
      [one, second].map((c) => ({ id: c.id, opensAt: new Date(Date.now() - 1000) })),
    );
    await releasesDomain.withdrawReleaseAsAdmin(db(), book.id);
    expect((await call(`/releases/${book.id}/epub`, { user: "reader" })).status).toBe(404);
    expect((await call(`/books/${book.id}/file`, { user: "reader" })).status).toBe(404);
    // The writer's own copy of their book stays theirs.
    expect((await call(`/releases/${book.id}/epub`, { user: "writer" })).status).toBe(200);
  });
});

describe("removing a release", () => {
  it("deletes one no published read used, files and all", async () => {
    const book = await release();
    await chapter(book.id, { title: "One", format: "markdown", content: "Text.", status: "ready" });
    const res = await call(`/releases/${book.id}`, { method: "DELETE", user: "writer" });
    expect(await res.json()).toEqual({ withdrawn: false });
    expect(await db().select().from(schema.books)).toEqual([]);
    expect((await env.MEDIA.list({ prefix: `reader/${book.slug}/` })).objects).toEqual([]);
  });

  it("leaves one Foxing withdrew where it is", async () => {
    const book = await release();
    await releasesDomain.withdrawReleaseAsAdmin(db(), book.id);
    const res = await call(`/releases/${book.id}`, { method: "DELETE", user: "writer" });
    expect(res.status).toBe(403);
    expect((await db().select().from(schema.books))[0].withdrawnBy).toBe("admin");
  });

  it("withdraws one a published read used: notes and files stay while a seat is held, then the files go", async () => {
    const book = await release();
    const made = await openedChapter(book.id);
    await db().insert(schema.annotations).values({
      id: "n",
      userId: "reader",
      bookId: book.id,
      chapterId: made!.id,
      type: "note",
      body: "Mine.",
    });
    const res = await call(`/releases/${book.id}`, { method: "DELETE", user: "writer" });
    expect(await res.json()).toEqual({ withdrawn: true });
    const [row] = await db().select().from(schema.books);
    expect(row.withdrawnBy).toBe("writer");
    expect(await db().select().from(schema.annotations)).toHaveLength(1);

    expect(await releasesDomain.sweepWithdrawnReleases(db(), env.MEDIA)).toBe(0);
    // A canceled read's seats keep what had opened, so the files stay for them too.
    await db().update(schema.clubs).set({ cancelledAt: new Date() });
    expect(await releasesDomain.sweepWithdrawnReleases(db(), env.MEDIA)).toBe(0);
    expect(await env.MEDIA.head(`reader/${book.slug}/ch-${made!.id}.xhtml`)).not.toBeNull();

    await db().update(schema.clubMembers).set({ status: "left" });
    // A seat in a read that was never published holds nothing.
    await db().insert(schema.clubs).values({
      id: "draft",
      name: "Unpublished",
      slug: "unpublished",
      creatorId: "writer",
      currentBookId: book.id,
    });
    await db()
      .insert(schema.clubMembers)
      .values({ clubId: "draft", userId: "helper", role: "member", status: "active" });
    expect(await releasesDomain.sweepWithdrawnReleases(db(), env.MEDIA)).toBe(1);
    expect((await env.MEDIA.list({ prefix: `reader/${book.slug}/` })).objects).toEqual([]);
    expect(await db().select().from(schema.annotations)).toHaveLength(1);
    expect(await releasesDomain.sweepWithdrawnReleases(db(), env.MEDIA)).toBe(0);
  });
});
