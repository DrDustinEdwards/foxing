import { env } from "cloudflare:test";
import {
  addUpload,
  createDb,
  eraseAccountData,
  isPrivateSlug,
  removeUpload,
  schema,
  uploadFilesOf,
  UPLOAD_MAX_BYTES,
  views,
} from "@foxing/core";
import { eq } from "drizzle-orm";
import JSZip from "jszip";
import { noMoney, seedUser, testApi } from "./test-api";
import { describe, expect, it } from "vitest";

const db = () => createDb(env.DB);

async function epub(encryption?: string): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(
    "META-INF/container.xml",
    `<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>`,
  );
  zip.file(
    "c.opf",
    `<package><metadata><dc:title>My Own Book</dc:title><dc:creator>A. Writer</dc:creator><dc:language>en</dc:language><dc:identifier>x</dc:identifier></metadata>
     <manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest>
     <spine><itemref idref="c1"/></spine></package>`,
  );
  zip.file("c1.xhtml", `<html><body><p>Hello there.</p></body></html>`);
  if (encryption) zip.file("META-INF/encryption.xml", encryption);
  return zip.generateAsync({ type: "arraybuffer" });
}

async function user(id: string) {
  await db()
    .insert(schema.user)
    .values({
      id,
      name: id,
      email: `${id}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  await db().insert(schema.profiles).values({ id, username: id, subscriptionTier: "free" });
}

describe("uploaded books", () => {
  it("stores a private, readable book for the uploader only", async () => {
    await user("up-owner");
    await user("up-other");
    const { bookId, slug } = await addUpload(db(), env.MEDIA, { userId: "up-owner" }, await epub());

    expect(isPrivateSlug(slug)).toBe(true);
    expect(await env.MEDIA.head(`reader/${slug}/manifest.json`)).not.toBeNull();
    const [book] = await db().select().from(schema.books).where(eq(schema.books.id, bookId));
    expect(book).toMatchObject({ title: "My Own Book", author: "A. Writer", sourceType: "upload" });

    expect(await views.readerPage(db(), "up-owner", slug)).not.toBeNull();
    expect(await views.readerPage(db(), "up-other", slug)).toBeNull();
    expect(await views.readerPage(db(), null, slug)).toBeNull();

    await removeUpload(db(), env.MEDIA, "up-owner", bookId);
    expect(await env.MEDIA.head(`reader/${slug}/manifest.json`)).toBeNull();
  });

  it("removes every upload of a reader whose account is deleted, by an admin or by the reader, and nobody else's", async () => {
    await user("up-leaving");
    await user("up-staying");
    const gone = await addUpload(db(), env.MEDIA, { userId: "up-leaving" }, await epub());
    const kept = await addUpload(db(), env.MEDIA, { userId: "up-staying" }, await epub());

    await seedUser("admin");
    const res = await testApi({ checkAdminAccess: async () => true }).fetch(
      new Request("https://test.local/admin/users/up-leaving", {
        method: "DELETE",
        headers: { "x-test-user": "admin" },
      }),
      env as never,
    );
    expect(res.status).toBe(200);

    expect(await env.MEDIA.list({ prefix: `reader/${gone.slug}/` })).toMatchObject({ objects: [] });
    expect(await env.MEDIA.head(`reader/${kept.slug}/manifest.json`)).not.toBeNull();
    // The reader's own deletion: the erase drops the rows, and the files go once it has gone through.
    await user("up-self");
    const own = await addUpload(db(), env.MEDIA, { userId: "up-self" }, await epub());
    const removeFiles = await uploadFilesOf(db(), env.MEDIA, "up-self");
    await eraseAccountData(db(), "up-self", {}, noMoney());
    expect(await env.MEDIA.head(`reader/${own.slug}/manifest.json`)).not.toBeNull();
    await removeFiles();
    expect(await env.MEDIA.list({ prefix: `reader/${own.slug}/` })).toMatchObject({ objects: [] });

    const left = await db().select({ id: schema.books.id }).from(schema.books);
    expect(left.map((b) => b.id)).not.toContain(gone.bookId);
    expect(left.map((b) => b.id)).not.toContain(own.bookId);
    expect(left.map((b) => b.id)).toContain(kept.bookId);
  });

  it("refuses a DRM book and a file that is not an EPUB", async () => {
    await user("up-drm");
    const drm = await epub(
      `<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></EncryptedData></encryption>`,
    );
    await expect(addUpload(db(), env.MEDIA, { userId: "up-drm" }, drm)).rejects.toThrow(/DRM/);
    const quoted = await epub(
      `<encryption><EncryptedData><EncryptionMethod Algorithm='http://www.w3.org/2001/04/xmlenc#aes128-cbc'/></EncryptedData></encryption>`,
    );
    await expect(addUpload(db(), env.MEDIA, { userId: "up-drm" }, quoted)).rejects.toThrow(/DRM/);
    await expect(
      addUpload(db(), env.MEDIA, { userId: "up-drm" }, new TextEncoder().encode("hi").buffer),
    ).rejects.toThrow(/not a readable EPUB/);
  });

  it("refuses a small file that unpacks to more than the limit", async () => {
    await user("up-bomb");
    const zip = new JSZip();
    zip.file(
      "META-INF/container.xml",
      `<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>`,
    );
    zip.file("big.bin", new Uint8Array(50 * 1024 * 1024), { compression: "DEFLATE" });
    const bomb = await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
    expect(bomb.byteLength).toBeLessThan(1024 * 1024);
    await expect(addUpload(db(), env.MEDIA, { userId: "up-bomb" }, bomb)).rejects.toThrow(
      /too large once opened/,
    );
  });

  it("keeps to 25 MB and 50 books a reader", async () => {
    await user("up-limit");
    await expect(
      addUpload(db(), env.MEDIA, { userId: "up-limit" }, new ArrayBuffer(UPLOAD_MAX_BYTES + 1)),
    ).rejects.toThrow(/over 25 MB/);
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
    await expect(addUpload(db(), env.MEDIA, { userId: "up-limit" }, await epub())).rejects.toThrow(
      /50 uploaded books/,
    );
  });
});
