import { readFileSync } from "node:fs";
import { XMLValidator } from "fast-xml-parser";
import { describe, expect, it } from "vitest";
import { explodeEpub } from "../src/domain/epub-explode";
import { isKindle, openKindle } from "../src/domain/kindle";

// One small book, made into both kinds of Kindle file by calibre 7.6.
const fixture = (name: string) => readFileSync(`${import.meta.dirname}/fixtures/${name}`);
const sourceOf = (file: Buffer) => ({
  size: file.length,
  read: async (at: number, length: number) => new Uint8Array(file.subarray(at, at + length)),
});

async function opened(file: Buffer) {
  const files = new Map<string, string>();
  const { manifest } = await explodeEpub(
    await openKindle(sourceOf(file)),
    async (path, _, chunks) => {
      const parts: Uint8Array[] = [];
      for await (const chunk of chunks) parts.push(chunk);
      files.set(path, Buffer.concat(parts).toString());
    },
  );
  return { manifest, files };
}

/** Where the first record starts, which says how the book is packed and locked. */
const firstRecord = (file: Buffer) => file.readUInt32BE(78);

describe.each(["small.azw3", "small.mobi"])("%s", (name) => {
  it("opens as a book: its title, pages, pictures, and contents", async () => {
    const { manifest, files } = await opened(fixture(name));
    expect(manifest.metadata).toMatchObject({
      title: "Kindle Café & Co",
      author: "Ann Writer",
      language: "fr",
    });
    expect(manifest.toc.map((t) => t.title)).toEqual(["Part One", "Part Two", "Deep place"]);
    const pages = manifest.readingOrder.map((r) => files.get(r.href) ?? "");
    for (const page of pages) expect(XMLValidator.validate(page)).toBe(true);
    const text = pages.join("");
    expect(text.match(/Phrase \d+ of the été, “quoted” — naïve words\./g)).toHaveLength(360);
    const picture = /<img[^>]* src="([^"]+)"/.exec(text)?.[1] ?? "";
    expect(files.has(picture)).toBe(true);
  });

  it("has every link lead to a place in the page it names, the contents too", async () => {
    const { manifest, files } = await opened(fixture(name));
    const links = manifest.readingOrder.flatMap((r) =>
      [...(files.get(r.href) ?? "").matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]),
    );
    expect(links).toHaveLength(2);
    for (const link of [...links, ...manifest.toc.map((t) => t.href)]) {
      const [page, id] = link.split("#");
      expect(files.get(page), link).toContain(`id="${id}"`);
    }
    // The heading the second page's part begins at comes right after the place.
    const deep = manifest.toc[2].href.split("#");
    expect(
      files
        .get(deep[0])
        ?.split(`id="${deep[1]}"`)[1]
        ?.replace(/<[^>]*>|^[^>]*>/g, ""),
    ).toMatch(/^Deep place/);
  });
});

describe("a Kindle file Foxing does not open", () => {
  it("is one with DRM, of either kind", async () => {
    const locked = fixture("small.azw3");
    locked.writeUInt16BE(2, firstRecord(locked) + 12);
    await expect(openKindle(sourceOf(locked))).rejects.toThrow(/has DRM/);
    const kfx = Buffer.from("\xeaDRMION\xee and more", "latin1");
    await expect(isKindle(sourceOf(kfx))).rejects.toThrow(/has DRM/);
  });

  it("is one cut short, or packed in the way it cannot read", async () => {
    const whole = fixture("small.mobi");
    await expect(openKindle(sourceOf(whole.subarray(0, 4000)))).rejects.toThrow(/readable Kindle/);
    whole.writeUInt16BE(17480, firstRecord(whole));
    await expect(openKindle(sourceOf(whole))).rejects.toThrow(/cannot open yet/);
  });

  it("is not an EPUB, which is left to its own reader", async () => {
    expect(await isKindle(sourceOf(Buffer.from("PK\x03\x04")))).toBe(false);
  });
});

describe("a Kindle book's own files", () => {
  it("name their XML namespaces, which a reader on a phone asks for", async () => {
    const zip = await openKindle(sourceOf(fixture("small.azw3")));
    const read = async (name: string) => {
      const parts: Uint8Array[] = [];
      for await (const chunk of zip.read(zip.entries.get(name)!)) parts.push(chunk);
      return Buffer.concat(parts).toString();
    };
    for (const [name, namespace] of [
      ["META-INF/container.xml", "urn:oasis:names:tc:opendocument:xmlns:container"],
      ["book.opf", "http://purl.org/dc/elements/1.1/"],
      ["toc.ncx", "http://www.daisy.org/z3986/2005/ncx/"],
    ]) {
      const file = await read(name);
      expect(XMLValidator.validate(file), name).toBe(true);
      expect(file).toContain(namespace);
    }
  });

  it("is refused when its pages would pass the limits an EPUB is held to", async () => {
    await expect(
      openKindle(sourceOf(fixture("small.mobi")), { files: 2, fileBytes: 1, totalBytes: 1 }),
    ).rejects.toThrow(/more than 2 files|over/);
  });
});

/** A file of these records, as the Kindle format lists them. */
function records(...parts: Buffer[]) {
  const head = Buffer.alloc(78 + parts.length * 8);
  head.write("BOOKMOBI", 60, "latin1");
  head.writeUInt16BE(parts.length, 76);
  let at = head.length;
  parts.forEach((part, i) => {
    head.writeUInt32BE(at, 78 + i * 8);
    at += part.length;
  });
  return Buffer.concat([head, ...parts]);
}

/** The first record of an older, unpacked book with one record of text. */
function firstOf(contents = 0xffffffff) {
  const head = Buffer.alloc(248);
  head.writeUInt16BE(1, 0);
  head.writeUInt16BE(1, 8);
  head.write("MOBI", 16, "latin1");
  head.writeUInt32BE(232, 20);
  head.writeUInt32BE(65001, 28);
  head.writeUInt32BE(6, 36);
  head.writeUInt32BE(2, 108);
  head.writeUInt32BE(contents, 244);
  return head;
}

describe("a crafted Kindle file", () => {
  const open = (file: Buffer) => openKindle(sourceOf(file));

  it("is refused when its list runs past the record's end", async () => {
    const index = Buffer.alloc(224);
    index.write("INDX", 0, "latin1");
    index.writeUInt32BE(192, 4); // the tag table
    index.writeUInt32BE(1, 24); // one record of entries
    index.writeUInt32BE(20, 196);
    index.writeUInt32BE(1, 200);
    index.set([1, 1, 3, 0], 204);
    const entries = Buffer.alloc(40);
    entries.writeUInt32BE(28, 20);
    entries.writeUInt32BE(1, 24);
    entries.writeUInt16BE(34, 32);
    entries.set([0, 3, 0x7f, 0x7f, 0x7f, 0xff], 34); // 268 million bytes of values, none there
    await expect(
      open(records(firstOf(2), Buffer.from("<p>a</p>"), index, entries)),
    ).rejects.toThrow(/readable Kindle/);
    index.writeUInt32BE(0xffffff00, 196); // a tag table longer than its record
    await expect(
      open(records(firstOf(2), Buffer.from("<p>a</p>"), index, entries)),
    ).rejects.toThrow(/readable Kindle/);
  });

  it("is refused when its tags never close", async () => {
    const text = Buffer.from("<div>".repeat(2000));
    await expect(open(records(firstOf(), text))).rejects.toThrow(/readable Kindle/);
  });

  it("is refused when page breaks write the same tags out without end", async () => {
    const text = Buffer.from(
      `<div title="${"a".repeat(100_000)}">${"a<mbp:pagebreak/>".repeat(2000)}`,
    );
    await expect(open(records(firstOf(), text))).rejects.toThrow(/too large|too big/i);
  });
});
