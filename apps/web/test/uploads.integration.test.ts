import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import {
  addUpload,
  diaryDomain,
  eraseAccountData,
  getRecommendations,
  isPrivateSlug,
  libraryRepo,
  listChapters,
  groupRecommendations,
  removeUpload,
  schema,
  socialDomain,
  sweepUploads,
  unpackUpload,
  uploadFilesOf,
  views,
} from "@foxing/core";
import { UPLOAD_MAX_BYTES, UPLOAD_STORAGE_BYTES } from "@foxing/types";
import type * as W from "@foxing/types";
import { eq, sql } from "drizzle-orm";
import JSZip from "jszip";
import { RouterContextProvider } from "react-router";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { cloudflareContext } from "../app/context";
import { loader as ogBook } from "../app/routes/og-book";
import { callApi, db, fetchApi, json, noMoney, seedBook, seedUser, testApi } from "./test-api";

// The card's drawing is WebAssembly this pool cannot load; what is tested is whose book gets one.
vi.mock("../app/lib/og.server", () => ({ ogCard: async () => new Response("card") }));

const MB = 1024 * 1024;

const CONTAINER = `<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>`;

async function epub(
  extra: Record<string, string | Uint8Array> = {},
  compression: "STORE" | "DEFLATE" = "DEFLATE",
): Promise<Uint8Array<ArrayBuffer>> {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip");
  zip.file("META-INF/container.xml", CONTAINER);
  zip.file(
    "c.opf",
    `<package><metadata><dc:title>1984</dc:title><dc:creator>A. Writer</dc:creator><dc:language>en</dc:language><dc:identifier>x</dc:identifier></metadata>
     <manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
       <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest>
     <spine><itemref idref="c1"/></spine></package>`,
  );
  zip.file("c1.xhtml", PAGE);
  zip.file(
    "nav.xhtml",
    `<html><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">One</a></li><li><a href="c1.xhtml#two">Two</a></li></ol></nav></body></html>`,
  );
  for (const [name, content] of Object.entries(extra)) zip.file(name, content);
  return (await zip.generateAsync({ type: "uint8array", compression })) as Uint8Array<ArrayBuffer>;
}

const WORDS = Array.from({ length: 60 }, () => "word").join(" ");
// Two chapters in one file, the second at an anchor.
const PAGE = `<html><body onload="x()"><p>Hello there. ${WORDS}</p><h2 id="two">Two</h2><p>${WORDS}</p></body></html>`;

const add = (userId: string, bytes: Uint8Array<ArrayBuffer>) =>
  addUpload(db(), env.MEDIA, userId, { size: bytes.length, body: new Blob([bytes]).stream() });

async function row(bookId: string) {
  const [book] = await db().select().from(schema.books).where(eq(schema.books.id, bookId));
  return book;
}

const keys = async (slug: string) =>
  (await env.MEDIA.list({ prefix: `reader/${slug}/` })).objects.map((o) => o.key.split("/")[2]);

const library = async (userId: string) =>
  (await views.library(db(), userId, { status: "reading" })).books;

/** Uploads and unpacks a bad book; answers what the reader is told. */
async function problemOf(userId: string, bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  const { bookId, slug } = await add(userId, bytes);
  await unpackUpload(db(), env.MEDIA, bookId);
  const book = await row(bookId);
  expect(book).toMatchObject({ fileStatus: "failed", epubUrl: null });
  expect(await keys(slug)).toEqual([]);
  expect((await library(userId)).find((e) => e.bookId === bookId)).toMatchObject({
    fileStatus: "failed",
    fileProblem: book.fileProblem,
  });
  return book.fileProblem;
}

/** Makes the archive's directory say `size` for one file, as a crafted book would. */
function lieAboutSize(bytes: Uint8Array<ArrayBuffer>, name: string, size: number) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const decoder = new TextDecoder();
  for (let at = 0; at + 46 < bytes.length; at++) {
    if (data.getUint32(at, true) !== 0x02014b50) continue;
    const length = data.getUint16(at + 28, true);
    if (decoder.decode(bytes.subarray(at + 46, at + 46 + length)) === name)
      data.setUint32(at + 24, size, true);
  }
  return bytes;
}

describe("uploaded books", () => {
  beforeAll(() => seedUser("admin"));

  it("answers at once, then has a private, readable book for the uploader only", async () => {
    await seedUser("up-owner");
    await seedUser("up-other");
    const bytes = await epub({ "big.bin": new Uint8Array(3 * MB).fill(7), "book.epub": "mine" });
    const { bookId, slug, status } = await add("up-owner", bytes);
    expect(status).toBe("preparing");
    expect(isPrivateSlug(slug)).toBe(true);
    expect(await views.readerPage(db(), "up-owner", slug)).toBeNull();
    expect((await library("up-owner"))[0].fileStatus).toBe("preparing");

    await unpackUpload(db(), env.MEDIA, bookId);
    expect(await row(bookId)).toMatchObject({
      title: "1984",
      author: "A. Writer",
      sourceType: "upload",
      fileStatus: "ready",
    });
    const files = await keys(slug);
    expect(files).toEqual(expect.arrayContaining(["manifest.json", "position-list.json"]));
    expect(files).not.toContain("mimetype");
    const page = await env.MEDIA.get(`reader/${slug}/c1.xhtml`);
    expect(await page?.text()).toBe(PAGE.replace(` onload="x()"`, ""));
    // The chapters are filled by the same run, from the stored files, with the contents' anchors.
    const chapters = await listChapters(db(), bookId);
    expect(chapters.map((c) => [c.title, c.href, c.fragment])).toEqual([
      ["One", "c1.xhtml", null],
      ["Two", "c1.xhtml", "two"],
    ]);
    expect(chapters[1].startProgression).toBeGreaterThan(0.4);
    const manifest = await (await env.MEDIA.get(`reader/${slug}/manifest.json`))!.json<{
      toc: { href: string }[];
    }>();
    expect(manifest.toc.map((t) => t.href)).toEqual(["c1.xhtml", "c1.xhtml#two"]);
    expect((await env.MEDIA.head(`reader/${slug}/big.bin`))?.size).toBe(3 * MB);
    expect((await env.MEDIA.head(`reader/${slug}/book.epub`))?.size).toBe(bytes.length);

    expect(await views.readerPage(db(), "up-owner", slug)).not.toBeNull();
    expect(await views.readerPage(db(), "up-other", slug)).toBeNull();
    expect(await views.readerPage(db(), null, slug)).toBeNull();

    // Taking books off the shelves leaves an upload: only Remove upload deletes its file, and it is on the shelf.
    expect(await libraryRepo.removeFromLibrary(db(), "up-owner", bookId)).toBe(false);
    expect(await library("up-owner")).toHaveLength(1);
    // On a shelf the reader made, it is known for an upload too.
    const shelf = await libraryRepo.createShelf(db(), "up-owner", { name: "Mine" });
    await libraryRepo.addBookToShelf(db(), "up-owner", shelf.id, bookId);
    const detail = await views.shelfDetail(db(), "up-owner", shelf.id);
    expect(detail?.books[0]).toMatchObject({ id: bookId, fileStatus: "ready" });

    await removeUpload(db(), env.MEDIA, "up-owner", bookId);
    expect(await keys(slug)).toEqual([]);
  });

  it("shows nothing of an upload to another reader or a signed-out visitor, on any surface", async () => {
    const [owner, friend] = ["up-private", "up-friend"];
    await seedUser(owner, "free", { visibility: { profile: "public", progress: "public" } });
    await seedUser(friend, "plus");
    const { bookId, slug } = await add(owner, await epub());
    await unpackUpload(db(), env.MEDIA, bookId);
    await db()
      .update(schema.books)
      .set({ title: "Hushed Ledger", author: "Quill Secretary", subjects: ["mystery"] })
      .where(eq(schema.books.id, bookId));
    await seedBook("up-classic", { title: "Open Classic", subjects: ["mystery"] });
    await seedBook("up-classic-2", {
      title: "By The Same Hand",
      author: "Quill Secretary",
      epubUrl: "https://epub/2",
      coverUrl: "https://cover/2",
    });
    await db().insert(schema.follows).values({ followerId: friend, followingId: owner });
    await db().insert(schema.closeFriends).values({ userId: owner, friendId: friend });

    // The owner does with it everything a reader can do with a book, and with a classic beside it.
    const api = testApi({ checkAdminAccess: async () => true });
    const shelf = await libraryRepo.createShelf(db(), owner, { name: "Mine", isPublic: true });
    for (const id of [bookId, "up-classic"]) {
      const body = { status: "finished" };
      const put = await callApi(api, `/library/${id}`, { method: "PUT", user: owner, body });
      expect(put.status).toBe(200);
      await libraryRepo.addBookToShelf(db(), owner, shelf.id, id);
      const entry = { bookId: id, ratingHalf: 10, review: "Quite good.", visibility: "public" };
      await diaryDomain.createEntry(db(), { userId: owner }, entry as never);
    }
    const [entry] = await db()
      .select()
      .from(schema.diaryEntries)
      .where(eq(schema.diaryEntries.bookId, bookId));
    const activity = () =>
      db().select().from(schema.activityEvents).where(eq(schema.activityEvents.userId, owner));
    expect.soft(JSON.stringify(await activity())).not.toContain("Hushed Ledger");
    // Rows from before uploads were kept out of the feed: one names the book, one a book since removed.
    const old = { userId: owner, type: "started_book", data: { title: "Hushed Ledger" } };
    await db()
      .insert(schema.activityEvents)
      .values([{ ...old, bookId }, old]);
    await db().insert(schema.annotations).values({
      userId: owner,
      type: "highlight",
      bookId,
      selectedText: "x",
      visibility: "public",
    });
    const list = await socialDomain.createList(
      db(),
      { userId: owner },
      { title: "L", isPublic: true },
    );
    await db()
      .insert(schema.readingListBooks)
      .values([
        { listId: list.id, bookId, note: "Hushed Ledger" },
        { listId: list.id, bookId: "up-classic" },
      ]);

    const year = new Date().getUTCFullYear();
    const secret = new RegExp(`Hushed|${slug}|${bookId}`);
    const surfaces = [
      `/u/${owner}`,
      `/u/${owner}/recap/${year}`,
      `/lists/${list.id}`,
      `/diary/${entry.id}`,
      `/books/${slug}`,
      `/books/${bookId}`,
      `/books/${bookId}/reader`,
      `/books/${bookId}/chapters`,
      `/books/${bookId}/notes`,
      "/search?q=ledger",
      "/search/suggest?q=ledger",
      "/discover",
      "/feed",
    ];
    const read = async (path: string, user?: string) => (await callApi(api, path, { user })).text();
    for (const user of [friend, undefined])
      for (const path of surfaces)
        expect.soft(await read(path, user), `${path} for ${user ?? "nobody"}`).not.toMatch(secret);
    // What the visitor does see is there, so the silence above is not an empty page.
    const profile = (await views.profilePage(db(), owner, friend)) as W.ProfilePage & {
      isPrivate: false;
    };
    expect.soft(profile).toMatchObject({ booksRead: 1, highlightCount: 0 });
    expect.soft(profile.publicShelves.map((s) => s.bookCount)).toEqual([1]);
    expect.soft(profile.finishedBooks.map((b) => b.title)).toEqual(["Open Classic"]);
    expect.soft(profile.diary.map((d) => d.book?.title)).toEqual(["Open Classic"]);
    expect.soft(await read("/feed", friend)).toContain("Open Classic");

    // The share card, for anyone.
    const context = new RouterContextProvider();
    context.set(cloudflareContext, { env, ctx: createExecutionContext() } as never);
    const request = new Request(`https://foxing.test/og/book/${slug}`);
    const card = ogBook({ context, request, params: { slug } } as never);
    await expect.soft(card).rejects.toMatchObject({ status: 404 });

    // Another reader who has its id gets no title by using it.
    const mine = await libraryRepo.createShelf(db(), friend, { name: "Theirs" });
    await callApi(api, `/library/${bookId}`, {
      method: "PUT",
      user: friend,
      body: { status: "reading" },
    });
    await libraryRepo.addBookToShelf(db(), friend, mine.id, bookId);
    for (const path of [
      "/library?status=reading",
      `/shelves/${mine.id}`,
      `/shelves/${mine.id}/books`,
    ])
      expect.soft(await read(path, friend), path).not.toMatch(/Hushed|Quill/);
    const log = { method: "POST", user: friend, body: { bookId } };
    expect.soft((await callApi(api, "/diary", log)).status).toBe(404);
    const own = await socialDomain.createList(db(), { userId: friend }, { title: "Theirs" });
    expect
      .soft((await callApi(api, `/lists/${own.id}/books`, { ...log, method: "PUT" })).status)
      .toBe(404);

    // The admin's catalog, which the admin MCP reads.
    for (const path of ["/admin/books?q=Hushed", "/admin/catalog-health?limit=50"])
      expect.soft(await read(path, "admin"), path).not.toMatch(/Hushed/);
    for (const path of ["/admin/books?q=Open", "/admin/catalog-health?limit=50"])
      expect.soft(await read(path, "admin"), path).toContain("Open Classic");
    for (const [method, path, body] of [
      ["PATCH", `/admin/books/${bookId}`, { title: "Renamed" }],
      ["POST", `/admin/books/${bookId}/staff-pick`, { on: true }],
    ] as const)
      expect.soft((await callApi(api, path, { method, user: "admin", body })).status).toBe(404);

    // Suggestions: what a group is told, and what the model is.
    const group = await groupRecommendations(db(), [owner], new Set(), 6);
    expect.soft(group.map((r) => r.bookId)).toContain("up-classic-2");
    expect.soft(JSON.stringify(group.map((r) => r.reason))).not.toMatch(/Hushed|Quill|you r/);
    await db()
      .update(schema.profiles)
      .set({ subscriptionTier: "plus", aiConsentAt: new Date() })
      .where(eq(schema.profiles.id, owner));
    let prompt = "";
    const caller = async (asked: unknown) => {
      prompt = JSON.stringify(asked);
      throw new Error("asked");
    };
    await getRecommendations(db(), owner, { caller: caller as never, kv: env.APP_KV });
    expect.soft(prompt).toContain("Open Classic by");
    expect.soft(prompt).not.toMatch(/Hushed/);

    // Its reader still has all of it.
    for (const path of [
      "/library?status=finished",
      `/shelves/${shelf.id}`,
      "/diary",
      `/u/${owner}`,
      `/recap/${year}`,
      `/books/${slug}/reader`,
    ])
      expect.soft(await read(path, owner), path).toContain("Hushed Ledger");
  });

  it("is ready without chapters when its chapters cannot be stored", async () => {
    await seedUser("up-nochap");
    const { bookId } = await add("up-nochap", await epub());
    const noChapters = new Proxy(env.MEDIA, {
      get(target, property) {
        if (property === "get")
          return (key: string, options?: R2GetOptions) =>
            options ? target.get(key, options) : Promise.reject(new Error("R2 is down"));
        const value = Reflect.get(target, property) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await unpackUpload(db(), noChapters, bookId);
    expect((await row(bookId)).fileStatus).toBe("ready");
    expect(await listChapters(db(), bookId)).toEqual([]);
  });

  it("fails a DRM book and a file that is not an EPUB, saying why", async () => {
    await seedUser("up-drm");
    const aes = "http://www.w3.org/2001/04/xmlenc#aes128-cbc";
    for (const quoted of [`"${aes}"`, `'${aes}'`])
      expect(
        await problemOf(
          "up-drm",
          await epub({
            "META-INF/encryption.xml": `<encryption><EncryptedData><EncryptionMethod Algorithm=${quoted}/></EncryptedData></encryption>`,
          }),
        ),
      ).toMatch(/DRM/);
    expect(await problemOf("up-drm", await epub({ "META-INF/rights.xml": "<rights/>" }))).toMatch(
      /DRM/,
    );
    expect(await problemOf("up-drm", new TextEncoder().encode("hi"))).toMatch(
      /not a readable EPUB/,
    );
    expect(await problemOf("up-drm", await epub({ "c.opf": "<package/>" }))).toMatch(
      /not a readable EPUB/,
    );
  });

  it("fails a book over a limit by its directory", async () => {
    await seedUser("up-bomb");
    expect(await problemOf("up-bomb", await epub({ "a.bin": new Uint8Array(51 * MB) }))).toMatch(
      /a file over 50 MB/,
    );
    const total = Object.fromEntries(
      Array.from({ length: 5 }, (_, i) => [`${i}.bin`, new Uint8Array(1)]),
    );
    let bomb = await epub(total);
    for (const name of Object.keys(total)) bomb = lieAboutSize(bomb, name, 45 * MB);
    expect(await problemOf("up-bomb", bomb)).toMatch(/too large once opened/);
    const pages = await epub({ "p.xhtml": "<b>a</b>".repeat(4 * MB) });
    expect(await problemOf("up-bomb", pages)).toMatch(/too large once opened/);
    const many = Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`f${i}.txt`, ""]));
    expect(await problemOf("up-bomb", await epub(many, "STORE"))).toMatch(/more than 5,000 files/);
  });

  it("fails a book whose directory lies about a size, while inflating it", async () => {
    await seedUser("up-lie");
    const hidden = { "big.bin": new Uint8Array(30 * MB), "c2.xhtml": `<p>${"x".repeat(5000)}</p>` };
    for (const [name, size] of [
      ["big.bin", 10],
      ["big.bin", 2 * MB],
      ["c2.xhtml", 10],
    ] as const)
      expect(await problemOf("up-lie", lieAboutSize(await epub(hidden), name, size))).toMatch(
        /too large once opened/,
      );
  });

  it("finishes a book whose first run died, and gives up after an hour", async () => {
    await seedUser("up-sweep");
    const dead = await add("up-sweep", await epub());
    await sweepUploads(db(), env.MEDIA);
    expect((await row(dead.bookId)).fileStatus).toBe("preparing"); // its first run may still be going
    await sweepUploads(db(), env.MEDIA, Date.now() + 5 * 60_000);
    expect((await row(dead.bookId)).fileStatus).toBe("ready");

    const stuck = await add("up-sweep", await epub());
    await sweepUploads(db(), env.MEDIA, Date.now() + 61 * 60_000);
    expect(await row(stuck.bookId)).toMatchObject({
      fileStatus: "failed",
      fileProblem: expect.stringMatching(/could not finish/),
    });
  });

  it("leaves a book to the sweep when storage fails, and clears one removed meanwhile", async () => {
    await seedUser("up-storage");
    const { bookId, slug } = await add("up-storage", await epub());
    /** Storage where one thing fails. */
    const down = (method: string) =>
      new Proxy(env.MEDIA, {
        get(target, property) {
          if (property === method) return () => Promise.reject(new Error("R2 is down"));
          const value = Reflect.get(target, property) as unknown;
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    const failing = down("put");
    await expect(unpackUpload(db(), failing, bookId)).rejects.toThrow(/R2 is down/);
    expect((await row(bookId)).fileStatus).toBe("preparing");

    // A refused book whose files storage will not delete still counts toward the reader's room.
    const kept = await add("up-storage", new TextEncoder().encode("not a book"));
    await expect(unpackUpload(db(), down("delete"), kept.bookId)).rejects.toThrow(/R2 is down/);
    expect(await row(kept.bookId)).toMatchObject({ fileStatus: "failed" });
    expect((await row(kept.bookId)).fileBytes).toBeGreaterThan(0);

    const removing = new Proxy(env.MEDIA, {
      get(target, property) {
        if (property === "head")
          return async (key: string) => {
            const stored = await target.head(key);
            await db().delete(schema.books).where(eq(schema.books.id, bookId));
            return stored;
          };
        const value = Reflect.get(target, property) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await unpackUpload(db(), removing, bookId);
    expect(await keys(slug)).toEqual([]);
  });

  it("answers 202 over the API and unpacks after the answer", async () => {
    await seedUser("up-api");
    const bytes = await epub();
    const post = (headers: Record<string, string>) => {
      const ctx = createExecutionContext();
      const request = new Request("https://test.local/uploads", {
        method: "POST",
        headers: { "x-test-user": "up-api", ...headers },
        body: bytes,
      });
      return { ctx, response: testApi().fetch(request, env as never, ctx) };
    };
    const { ctx, response } = post({ "Content-Length": String(bytes.length) });
    const answer = await response;
    expect(answer.status).toBe(202);
    const item = (await answer.json()) as { bookId: string; status: string; title: null };
    expect(item).toMatchObject({ status: "preparing", title: null });
    await waitOnExecutionContext(ctx);
    expect((await row(item.bookId)).fileStatus).toBe("ready");

    const over = post({ "Content-Length": String(UPLOAD_MAX_BYTES + 1) });
    expect((await over.response).status).toBe(413);
  });

  describe("over the API", () => {
    const send = (init: {
      method: string;
      path: string;
      user?: string;
      body?: Uint8Array<ArrayBuffer>;
      length?: number;
    }) => {
      const headers: Record<string, string> = {};
      if (init.user) headers["x-test-user"] = init.user;
      if (init.length !== undefined) headers["Content-Length"] = String(init.length);
      return fetchApi(
        testApi(),
        new Request(`https://test.local${init.path}`, {
          method: init.method,
          headers,
          body: init.body && new Blob([init.body]),
        }),
      );
    };
    const uploadsOf = (userId: string) =>
      db().select().from(schema.books).where(eq(schema.books.addedBy, userId));
    const stored = async () => (await env.MEDIA.list({ prefix: "reader/" })).objects.length;

    it("refuses an upload that is signed out, has no length, or is longer than it said", async () => {
      await seedUser("up-refused");
      const bytes = await epub();
      const before = await stored();
      const post = { method: "POST", path: "/uploads", body: bytes };

      expect((await send({ ...post, length: bytes.length })).status).toBe(401);
      const noLength = await send({ ...post, user: "up-refused", length: 0 });
      expect(noLength.status).toBe(411);
      expect((await json<{ code: string }>(noLength)).code).toBe("length_required");
      const noBody = await send({ method: "POST", path: "/uploads", user: "up-refused" });
      expect(noBody.status).toBe(411);
      // Ten bytes were declared and a whole book sent: none of it is kept.
      const longer = await send({ ...post, user: "up-refused", length: 10 });
      expect(longer.ok).toBe(false);

      expect(await uploadsOf("up-refused")).toEqual([]);
      expect(await stored()).toBe(before);
    });

    it("removes an upload for its owner only", async () => {
      const [owner, other] = ["up-remover", "up-not-owner"];
      await seedUser(owner);
      await seedUser(other);
      const { bookId, slug } = await add(owner, await epub());
      await unpackUpload(db(), env.MEDIA, bookId);
      const files = await keys(slug);
      expect(files).toContain("book.epub");
      const remove = (user?: string, id = bookId) =>
        send({ method: "DELETE", path: `/uploads/${id}`, user });

      expect((await remove()).status).toBe(401);
      // Another reader's upload is not there to remove.
      expect((await remove(other)).status).toBe(404);
      expect(await row(bookId)).toMatchObject({ addedBy: owner });
      expect(await keys(slug)).toEqual(files);

      expect((await remove(owner)).status).toBe(200);
      expect(await row(bookId)).toBeUndefined();
      expect(await keys(slug)).toEqual([]);
      expect((await remove(owner)).status).toBe(404);
    });

    it("never removes a catalog book", async () => {
      await seedUser("up-admin");
      await seedBook("up-not-an-upload", { addedBy: "up-admin" });
      const res = await send({
        method: "DELETE",
        path: "/uploads/up-not-an-upload",
        user: "up-admin",
      });
      expect(res.status).toBe(404);
      expect(await row("up-not-an-upload")).toBeDefined();
    });
  });

  it("keeps to 40 MB a book and 2 GB a reader, counting the files made from each book", async () => {
    await seedUser("up-limit");
    const body = new Blob([]).stream();
    await expect(
      addUpload(db(), env.MEDIA, "up-limit", { size: UPLOAD_MAX_BYTES + 1, body }),
    ).rejects.toThrow(/over 40 MB/);
    const file = await epub();
    const { bookId } = await add("up-limit", file);
    await unpackUpload(db(), env.MEDIA, bookId);
    const kept = (await row(bookId))?.fileBytes ?? 0;
    expect(kept).toBeGreaterThan(file.byteLength);
    await db()
      .insert(schema.books)
      .values({
        title: "u",
        author: "x",
        slug: "u_fill",
        source: "upload",
        sourceType: "upload",
        language: "en",
        addedBy: "up-limit",
        fileBytes: UPLOAD_STORAGE_BYTES - kept - file.byteLength,
      });
    // The file itself fits; the files made from it do not, which is known once it is unpacked.
    const tight = await add("up-limit", file);
    await unpackUpload(db(), env.MEDIA, tight.bookId);
    expect(await row(tight.bookId)).toMatchObject({ fileStatus: "failed", fileBytes: 0 });
    expect((await row(tight.bookId))?.fileProblem).toMatch(/can take 2 GB/);
    await add("up-limit", file);
    await expect(add("up-limit", file)).rejects.toThrow(/can take 2 GB/);
    // Two sent at once both pass the first look; the second look, with the rows written, refuses and leaves no file behind.
    await seedUser("up-race");
    await db()
      .insert(schema.books)
      .values({
        title: "u",
        author: "x",
        slug: "u_race",
        source: "upload",
        sourceType: "upload",
        language: "en",
        addedBy: "up-race",
        fileBytes: UPLOAD_STORAGE_BYTES - file.byteLength,
      });
    const folders = async () =>
      new Set(
        (await env.MEDIA.list({ prefix: "reader/" })).objects.map((o) => o.key.split("/")[1]),
      );
    const before = await folders();
    const both = await Promise.allSettled([add("up-race", file), add("up-race", file)]);
    const landed = both.flatMap((r) => (r.status === "fulfilled" ? [r.value.slug] : []));
    expect(landed.length).toBeLessThan(2);
    expect([...(await folders())].filter((slug) => !before.has(slug))).toEqual(landed);
    const [{ used }] = await db()
      .select({ used: sql<number>`sum(${schema.books.fileBytes})` })
      .from(schema.books)
      .where(eq(schema.books.addedBy, "up-race"));
    expect(used).toBeLessThanOrEqual(UPLOAD_STORAGE_BYTES);
  });

  it("removes every upload of a reader whose account is deleted, by an admin or by the reader, and nobody else's", async () => {
    await seedUser("up-leaving");
    await seedUser("up-staying");
    const gone = await add("up-leaving", await epub());
    const kept = await add("up-staying", await epub());
    await unpackUpload(db(), env.MEDIA, gone.bookId);
    await unpackUpload(db(), env.MEDIA, kept.bookId);

    const erase = (confirm?: string) =>
      callApi(testApi({ checkAdminAccess: async () => true }), "/admin/users/up-leaving", {
        method: "DELETE",
        user: "admin",
        body: { confirm },
      });
    const asked = await json<{ confirm: { token: string } }>(erase());
    expect((await erase(asked.confirm.token)).status).toBe(200);

    expect(await keys(gone.slug)).toEqual([]);
    expect(await env.MEDIA.head(`reader/${kept.slug}/manifest.json`)).not.toBeNull();
    // The reader's own deletion: the erase drops the rows, and the files go once it has gone through.
    await seedUser("up-self");
    const own = await add("up-self", await epub());
    await unpackUpload(db(), env.MEDIA, own.bookId);
    const removeFiles = await uploadFilesOf(db(), env.MEDIA, "up-self");
    await eraseAccountData(db(), "up-self", {}, noMoney(), []);
    expect(await env.MEDIA.head(`reader/${own.slug}/manifest.json`)).not.toBeNull();
    await removeFiles();
    expect(await keys(own.slug)).toEqual([]);

    const left = await db().select({ id: schema.books.id }).from(schema.books);
    expect(left.map((b) => b.id)).not.toContain(gone.bookId);
    expect(left.map((b) => b.id)).not.toContain(own.bookId);
    expect(left.map((b) => b.id)).toContain(kept.bookId);
  });
});
