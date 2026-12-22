import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { epubStream } from "../src/domain/book-file";

const stream = (text: string) => new Blob([text]).stream() as ReadableStream<Uint8Array>;

describe("epubStream", () => {
  it("packs files into an EPUB a ZIP reader opens, mimetype first and stored", async () => {
    const chapter = `<html><body><p>${"Call me Ishmael. ".repeat(4000)}</p></body></html>`;
    async function* files() {
      yield { path: "META-INF/container.xml", body: stream("<container/>") };
      yield { path: "OEBPS/ch 1 é.xhtml", body: stream(chapter) };
      yield { path: "OEBPS/empty.css", body: stream("") };
    }
    const bytes = new Uint8Array(await new Response(epubStream(files())).arrayBuffer());

    // EPUB OCF: the archive starts with a stored `mimetype` entry holding exactly the media type.
    expect(new TextDecoder().decode(bytes.slice(30, 38))).toBe("mimetype");
    expect(new TextDecoder().decode(bytes.slice(38, 58))).toBe("application/epub+zip");
    expect(bytes.length).toBeLessThan(chapter.length / 10); // deflated

    const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
    expect(Object.keys(zip.files)).toEqual([
      "mimetype",
      "META-INF/container.xml",
      "OEBPS/ch 1 é.xhtml",
      "OEBPS/empty.css",
    ]);
    expect(await zip.file("OEBPS/ch 1 é.xhtml")!.async("string")).toBe(chapter);
    expect(await zip.file("OEBPS/empty.css")!.async("string")).toBe("");
  });
});
