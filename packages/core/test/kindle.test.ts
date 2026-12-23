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
