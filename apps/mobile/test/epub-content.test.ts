import JSZip from "jszip";
import { beforeEach, expect, test, vi } from "vitest";

let book = new ArrayBuffer(0);
const readFile = vi.fn(async () => book);
vi.mock("expo-file-system", () => ({
  File: class {
    arrayBuffer = readFile;
  },
}));
vi.mock("@/lib/book-file", () => ({ bookFileOnPhone: (key: string) => key }));

const { epubHtmlToText, forgetBook, getChapterText } = await import("../lib/epub-content");

async function pack(opf: string) {
  const zip = new JSZip();
  zip.file("META-INF/container.xml", `<rootfile media-type="x" full-path='OPS/book.opf'/>`);
  zip.file("OPS/book.opf", opf);
  zip.file("OPS/text/chapter 1.xhtml", "<html><head><title>No</title></head><p>One.</p></html>");
  zip.file("OPS/text/Tom & Huck.xhtml", "<p>Two.</p>");
  book = await zip.generateAsync({ type: "arraybuffer" });
}

beforeEach(() => {
  forgetBook();
  readFile.mockClear();
});

test("a chapter is found by its href, whichever quotes and prefix the package file uses", async () => {
  await pack(
    `<opf:item id='c1' href='text/chapter%201.xhtml'/><opf:spine><opf:itemref idref='c1'/></opf:spine>`,
  );
  expect(await getChapterText("b1", "text/chapter%201.xhtml#p2")).toBe("One.");
  expect(await getChapterText("b1", "OPS/text/chapter 1.xhtml")).toBe("One.");
  expect(await getChapterText("b1", "text/none.xhtml")).toBe("");
  expect(readFile).toHaveBeenCalledTimes(1);
  // Only the book last read from stays unpacked.
  await getChapterText("b2", "text/none.xhtml");
  await getChapterText("b1", "text/none.xhtml");
  expect(readFile).toHaveBeenCalledTimes(3);
});

test("a path in the package file is XML text, so its ampersand is read as one", async () => {
  await pack(
    `<item id="c2" href="text/Tom%20&amp;%20Huck.xhtml"/><spine><itemref idref="c2"/></spine>`,
  );
  expect(await getChapterText("b1", "OPS/text/Tom%20&%20Huck.xhtml")).toBe("Two.");
});

test("a book that lists no chapters is an error, not a book of empty ones", async () => {
  await pack("<package/>");
  await expect(getChapterText("b1", "text/chapter%201.xhtml")).rejects.toThrow("no chapters");
});

test("the author's own characters are kept, the page's title is not, and paragraphs stay apart", () => {
  const page =
    "<head><title>Emma</title></head><header>I</header><p>Caf&eacute;&nbsp;&mdash; she  said&#8230;</p><p>So.<br/>Yes.</p>";
  expect(epubHtmlToText(page)).toBe("ICaf\u00e9 \u2014 she said\u2026\nSo.\nYes.");
});
