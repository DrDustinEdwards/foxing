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

  it("keeps entities, empty elements, comments and CDATA as written", async () => {
    const input = '<p class="x">a&nbsp;b<br/><span></span><!--c--><![CDATA[<x>]]></p>';
    expect(await clean(input)).toBe(input);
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
