import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import {
  addUpload,
  createDb,
  eraseAccountData,
  isPrivateSlug,
  listChapters,
  removeUpload,
  schema,
  sweepUploads,
  unpackUpload,
  uploadFilesOf,
  UPLOAD_MAX_BYTES,
  views,
} from "@foxing/core";
import { eq } from "drizzle-orm";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { noMoney, seedUser, testApi } from "./test-api";

const db = () => createDb(env.DB);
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

/** Uploads and unpacks a bad book; answers what the reader is told. */
async function problemOf(userId: string, bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  const { bookId, slug } = await add(userId, bytes);
  await unpackUpload(db(), env.MEDIA, bookId);
  const book = await row(bookId);
  expect(book).toMatchObject({ fileStatus: "failed", epubUrl: null });
  expect(await keys(slug)).toEqual([]);
  expect((await views.library(db(), userId)).find((e) => e.bookId === bookId)).toMatchObject({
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
  it("answers at once, then has a private, readable book for the uploader only", async () => {
    await seedUser("up-owner");
    await seedUser("up-other");
    const bytes = await epub({ "big.bin": new Uint8Array(3 * MB).fill(7), "book.epub": "mine" });
    const { bookId, slug, status } = await add("up-owner", bytes);
    expect(status).toBe("preparing");
    expect(isPrivateSlug(slug)).toBe(true);
    expect(await views.readerPage(db(), "up-owner", slug)).toBeNull();
    expect((await views.library(db(), "up-owner"))[0].fileStatus).toBe("preparing");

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

    await removeUpload(db(), env.MEDIA, "up-owner", bookId);
    expect(await keys(slug)).toEqual([]);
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
    const failing = new Proxy(env.MEDIA, {
      get(target, property) {
        if (property === "put") return () => Promise.reject(new Error("R2 is down"));
        const value = Reflect.get(target, property) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await expect(unpackUpload(db(), failing, bookId)).rejects.toThrow(/R2 is down/);
    expect((await row(bookId)).fileStatus).toBe("preparing");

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

  it("keeps to 40 MB and 50 books a reader", async () => {
    await seedUser("up-limit");
    const body = new Blob([]).stream();
    await expect(
      addUpload(db(), env.MEDIA, "up-limit", { size: UPLOAD_MAX_BYTES + 1, body }),
    ).rejects.toThrow(/over 40 MB/);
    for (let i = 0; i < 50; i++)
      await db()
        .insert(schema.books)
        .values({
          title: `u${i}`,
          author: "x",
          slug: `u_fill${i}`,
          source: "upload",
          sourceType: "upload",
          language: "en",
          addedBy: "up-limit",
        });
    await expect(add("up-limit", await epub())).rejects.toThrow(/50 uploaded books/);
  });

  it("removes every upload of a reader whose account is deleted, by an admin or by the reader, and nobody else's", async () => {
    await seedUser("up-leaving");
    await seedUser("up-staying");
    const gone = await add("up-leaving", await epub());
    const kept = await add("up-staying", await epub());
    await unpackUpload(db(), env.MEDIA, gone.bookId);
    await unpackUpload(db(), env.MEDIA, kept.bookId);

    await seedUser("admin");
    const res = await testApi({ checkAdminAccess: async () => true }).fetch(
      new Request("https://test.local/admin/users/up-leaving", {
        method: "DELETE",
        headers: { "x-test-user": "admin" },
      }),
      env as never,
    );
    expect(res.status).toBe(200);

    expect(await keys(gone.slug)).toEqual([]);
    expect(await env.MEDIA.head(`reader/${kept.slug}/manifest.json`)).not.toBeNull();
    // The reader's own deletion: the erase drops the rows, and the files go once it has gone through.
    await seedUser("up-self");
    const own = await add("up-self", await epub());
    await unpackUpload(db(), env.MEDIA, own.bookId);
    const removeFiles = await uploadFilesOf(db(), env.MEDIA, "up-self");
    await eraseAccountData(db(), "up-self", {}, noMoney());
    expect(await env.MEDIA.head(`reader/${own.slug}/manifest.json`)).not.toBeNull();
    await removeFiles();
    expect(await keys(own.slug)).toEqual([]);

    const left = await db().select({ id: schema.books.id }).from(schema.books);
    expect(left.map((b) => b.id)).not.toContain(gone.bookId);
    expect(left.map((b) => b.id)).not.toContain(own.bookId);
    expect(left.map((b) => b.id)).toContain(kept.bookId);
  });
});
