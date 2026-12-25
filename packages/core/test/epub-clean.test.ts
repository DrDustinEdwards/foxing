import { describe, expect, it } from "vitest";
import { cleanBookMarkup } from "../src/domain/epub-clean";

/** The cleaned page, read `step` bytes at a time. */
async function clean(source: string, step = 64 * 1024): Promise<string> {
  const bytes = new TextEncoder().encode(source);
  const chunks: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += step) chunks.push(bytes.subarray(at, at + step));
  let out = "";
  const decoder = new TextDecoder();
  for await (const chunk of cleanBookMarkup(chunks)) out += decoder.decode(chunk, { stream: true });
  return out + decoder.decode();
}

describe("cleanBookMarkup", () => {
  it("removes script, frames, forms and meta refresh with their content", async () => {
    const out = await clean(
      '<html><head><meta http-equiv="refresh" content="0;url=https://x.example"/><base href="https://x.example/"/>' +
        '<script>alert(1)</script></head><body><form action="/x"><input name="a"/></form>' +
        '<iframe src="https://x.example"><p>in</p></iframe><object data="a"/><p>kept</p></body></html>',
    );
    expect(out).toBe("<html><head></head><body><p>kept</p></body></html>");
  });

  it("removes event handlers and unsafe link schemes, keeps safe ones", async () => {
    const out = await clean(
      '<p><a href="java&#x73;cript:alert(1)" onclick="x()">a</a><a href="  jav&Tab;ascript:1">b</a>' +
        '<a href="chapter2.xhtml#n1">c</a><a href="https://example.com/?a=1&amp;b=2">d</a>' +
        '<img src="data:image/png;base64,AAAA" alt="e"/><img src="data:text/html,x"/>' +
        '<svg><a xlink:href="javascript:1"><text onload="x()">f</text></a><set attributeName="href" to="javascript:1"/></svg></p>',
    );
    expect(out).toBe(
      "<p><a>a</a><a>b</a>" +
        '<a href="chapter2.xhtml#n1">c</a><a href="https://example.com/?a=1&amp;b=2">d</a>' +
        '<img src="data:image/png;base64,AAAA" alt="e"/><img/>' +
        "<svg><a><text>f</text></a></svg></p>",
    );
  });

  it("keeps the XML declaration and doctype intact", async () => {
    const page = '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Hi</p></body></html>';
    const declared = `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n${page}`;
    expect(await clean(declared)).toBe(declared);
  });

  it("keeps entities and empty elements as written, and CDATA as text", async () => {
    const input = '<p class="x">a&nbsp;b<br/><span></span></p>';
    expect(await clean(input)).toBe(input);
    expect(await clean("<p><![CDATA[<script>x</script>]]></p>")).not.toContain("<script");
  });

  it("drops comments, which a browser reading the page as HTML ends sooner than this parser does", async () => {
    expect(await clean("<p>a<!--c-->b</p>")).toBe("<p>ab</p>");
    for (const open of ["<!-->", "<!--->"])
      expect(
        await clean(`<p>${open}<script>alert(1)</script><img src="x" onerror="y"/>--></p>`),
      ).toBe("<p></p>");
  });

  it("fetches nothing from elsewhere: no remote picture, stylesheet or entity, while a link stays", async () => {
    const out = await clean(
      '<?xml-stylesheet href="https://x.example/a.css"?><!DOCTYPE html [<!ENTITY a SYSTEM "https://x.example/b">]>' +
        '<html><head><meta name="title" content="A refreshing read"/></head><body><img src="https://x.example/p.png"/>' +
        '<link rel="preload" as="image" imagesrcset="https://x.example/p.png 2x"/>' +
        '<img src="//x.example/p.png"/><a href="https://x.example/">e</a></body></html>',
    );
    expect(out.match(/x\.example/g)).toHaveLength(1);
    expect(out).toContain('<a href="https://x.example/">e</a>');
    expect(out).toContain('content="A refreshing read"');
  });

  it("writes out a book's own names for characters, and none that could hold markup or an address", async () => {
    const input =
      '<!DOCTYPE html [<!ENTITY nbsp "&#160;"><!ENTITY e1 "é"><!ENTITY lt2 "&#60;"><!ENTITY js "javascript:1">]>' +
      '<p title="&e1;">a&nbsp;b&lt2;&amp;<a href="&js;">c</a></p>';
    const page = '<!DOCTYPE html><p title="é">a\u00a0b&lt2;&amp;<a href="&js;">c</a></p>';
    for (const step of [1, 7, 4096]) expect(await clean(input, step)).toBe(page);
  });

  it("cleans the same however the file is cut up", async () => {
    const input =
      '<html><head><script>alert(1)</script></head><body onload="x()"><p class="é">caf\u00e9 &amp; 😀</p>' +
      '<a href="javascript:1">b</a><!--c--><![CDATA[<x>]]><br/></body></html>';
    const whole = await clean(input);
    expect(whole).not.toMatch(/script|onload/);
    for (const step of [1, 3, 7]) expect(await clean(input, step)).toBe(whole);
  });

  it("refuses markup built to exhaust the parser", async () => {
    await expect(clean("<a>".repeat(6000))).rejects.toThrow(/not a readable EPUB/);
    const attributes = Array.from({ length: 1001 }, (_, i) => `a${i}="1"`).join(" ");
    await expect(clean(`<p ${attributes}/>`)).rejects.toThrow(/not a readable EPUB/);
    await expect(clean(`<!--${"x".repeat(9 * 1024 * 1024)}`)).rejects.toThrow(
      /not a readable EPUB/,
    );
  });
});
