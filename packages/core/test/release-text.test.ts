// A writer's chapter from Markdown, HTML and Word, cleaned to the one stored XHTML file (domain/release-text.ts).
import { parseDocument } from "htmlparser2";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  CHAPTER_MAX_BYTES,
  DOCX_MAX_BYTES,
  chapterBody,
  chapterBodyOf,
  chapterDocument,
  cleanMarkup,
} from "../src/domain/release-text";
import { PNG as PICTURE_BYTES } from "./release-fixtures";

const PNG = PICTURE_BYTES.toString("base64");
const PICTURE = `data:image/png;base64,${PNG}`;

const html = (content: string) => chapterBody({ format: "html", content });
const markdown = (content: string) => chapterBody({ format: "markdown", content });
const refusal = (run: Promise<unknown>) =>
  run.then(
    () => "accepted",
    (err: { code?: string; status?: number; message: string }) => {
      expect(err.code).toBe("validation");
      expect(err.status).toBe(422);
      return err.message;
    },
  );

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const NS = `${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"`;

/** A Word file as Word writes one: the parts named, zipped. */
async function docx(body: string, parts: Record<string, string | Uint8Array> = {}) {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`,
  );
  for (const [path, content] of Object.entries(parts)) zip.file(path, content);
  return zip.generateAsync({ type: "arraybuffer" });
}
const word = async (body: string, parts?: Record<string, string | Uint8Array>) =>
  chapterBody({ format: "docx", bytes: await docx(body, parts) });
const p = (text: string, pPr = "") =>
  `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const rels = (inner: string) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner}</Relationships>`;

describe("HTML intake", () => {
  it("keeps plain markup as well-formed XHTML that cleanBookMarkup leaves alone", async () => {
    const body = await html(
      `<h2 id="one">One &amp; two</h2><p>A <em>fine</em>&nbsp;day<br>and <a href="https://example.com/?a=1&b=2">a link</a>.</p><hr><img src="${PICTURE}" alt='The "sea"' width="10">`,
    );
    expect(body).toBe(
      `<h2 id="one">One &amp; two</h2><p>A <em>fine</em>\u00a0day<br/>and <a href="https://example.com/?a=1&amp;b=2">a link</a>.</p><hr/><img src="${PICTURE}" alt="The &quot;sea&quot;" width="10"/>`,
    );
    expect(await cleanMarkup(body)).toBe(body);
  });

  it("drops what can run or load, with its content, and unwraps what it does not know", async () => {
    const body = await html(
      `<script>alert(1)</script><style>p{background:url(https://evil.example/x)}</style><p onclick="steal()" style="background:url(https://evil.example/y)" class="big">Hi <font color="red">there</font> <blink>you</blink></p><iframe src="https://evil.example"></iframe><svg><text>svg</text></svg><form><input value="x">form</form><video src="https://evil.example/v.mp4">video</video><link rel="stylesheet" href="https://evil.example/s.css">`,
    );
    expect(body).toBe("<p>Hi there you</p>");
  });

  it("keeps a link only to the web, to mail or inside the chapter", async () => {
    const body = await html(
      `<p><a href="javascript:alert(1)">a</a><a href=" JaVaScRiPt:alert(1)">b</a><a href="data:text/html,x">c</a><a href="/account">d</a><a href="mailto:w@example.com">e</a><a href="#note-1">f</a><a href="HTTPS://example.com">g</a></p>`,
    );
    expect(body).toBe(
      `<p><a>a</a><a>b</a><a>c</a><a>d</a><a href="mailto:w@example.com">e</a><a href="#note-1">f</a><a href="HTTPS://example.com">g</a></p>`,
    );
  });

  it("refuses a chapter with a picture that is not inside the file, and says which it is", async () => {
    for (const [img, says] of [
      [`<img src="https://tracker.example/pixel.gif">`, "linked from another site"],
      [`<img src="//example.com/a.png">`, "linked from another site"],
      [`<img src="${PICTURE}" srcset="https://tracker.example/2x.png 2x">`, "linked from another"],
      [`<img src="pictures/a.png">`, "not in the file"],
      [`<img>`, "not in the file"],
      [`<img src="data:image/svg+xml;base64,PHN2Zy8+">`, "PNG, JPEG, GIF, or WebP"],
      [`<img src="data:text/html;base64,PHN2Zy8+">`, "PNG, JPEG, GIF, or WebP"],
    ])
      expect(await refusal(html(`<p>Text</p>${img}`))).toContain(says);
  });

  it("keeps only attributes that say what the text is", async () => {
    const body = await html(
      `<table data-x="1"><tr><td colspan="2" rowspan="x" bgcolor="red">a</td></tr></table><ol start="3" type="a"><li lang="fr" dir="rtl" title="t" id="9bad" tabindex="0">b</li></ol><p epub:type="footnote" aria-label="x">c</p>`,
    );
    expect(body).toBe(
      `<table><tr><td colspan="2">a</td></tr></table><ol start="3"><li lang="fr" dir="rtl" title="t">b</li></ol><p>c</p>`,
    );
  });

  it("refuses a chapter with nothing in it, and one that is too large", async () => {
    expect(await refusal(html("<p> </p><script>text</script>"))).toBe("This chapter has no text.");
    expect(await refusal(html(""))).toBe("This chapter has no text.");
    expect(await refusal(html(`<p>${"word ".repeat(CHAPTER_MAX_BYTES / 5 + 1)}</p>`))).toMatch(
      /over 2 MB/,
    );
    expect(await html(`<img src="${PICTURE}">`)).toBe(`<img src="${PICTURE}" alt=""/>`);
  });
});

describe("Markdown intake", () => {
  it("renders through Prelum, without its page furniture", async () => {
    const body = await markdown(
      `## The Storm\n\n"It's here," she said -- *quietly*.\n\n---\n\n> A letter\n\n- one\n- two\n\nA note.[^1]\n\n[^1]: The note.\n`,
    );
    expect(body).toContain(`<h2 id="the-storm">The Storm</h2>`);
    expect(body).toContain("<p>\u201cIt\u2019s here,\u201d she said \u2013 <em>quietly</em>.</p>");
    expect(body).toContain("<hr/>");
    expect(body).toContain("<blockquote>\n<p>A letter</p>\n</blockquote>");
    expect(body).toContain("<li>one</li>");
    expect(body).toContain(`<a href="#user-content-fn-1" id="user-content-fnref-1">1</a>`);
    expect(body).toContain(`<li id="user-content-fn-1">`);
    expect(body).not.toMatch(/class=|heading-anchor|aria-|data-/);
    expect(await cleanMarkup(body)).toBe(body);
  });

  it("keeps a picture written into the file and refuses any other", async () => {
    const body = await markdown(`Before.\n\n![The harbour](${PICTURE})\n\n![""](${PICTURE})`);
    expect(body).toContain(`<p><img src="${PICTURE}" alt="The harbour"/></p>`);
    expect(body).toContain(`<p><img src="${PICTURE}" alt=""/></p>`);
    expect(await refusal(markdown("![A map](https://example.com/map.png)"))).toMatch(
      /linked from another site/,
    );
    expect(await refusal(markdown("![A map](map.png)"))).toMatch(/not in the file/);
    // An address in a code sample is text, and a picture held in an <img> is no link.
    expect(await markdown('Use `<img src="https://example.com/x.png">`.')).toContain("&lt;img");
    expect(await markdown(`Hi <img alt="x" src="${PICTURE}">`)).toContain("Hi");
    expect(await refusal(markdown('Hi <img src="https://tracker.example/x.png">'))).toMatch(
      /linked from another site/,
    );
    expect(await refusal(markdown("![x](data:image/svg+xml;base64,PHN2Zy8+)"))).toMatch(
      /PNG, JPEG, GIF, or WebP/,
    );
  });

  it("drops raw HTML and unsafe links", async () => {
    const body = await markdown(
      `Text <script>alert(1)</script> <b onclick="x()">bold</b> [bad](javascript:alert(1)) [good](https://example.com)`,
    );
    expect(body).not.toMatch(/<script|onclick|href="javascript/);
    expect(body).toContain(`<a href="https://example.com">good</a>`);
  });

  it("passes on Prelum's own refusal as a sentence", async () => {
    expect(await refusal(markdown("![](https://example.com/a.png)"))).toMatch(/no alt text/);
  });
});

describe("Word intake", () => {
  it("reads headings, marks, breaks and quotes, joining the runs Word cuts a phrase into", async () => {
    const body = await word(
      p("Chapter One", '<w:pStyle w:val="Title"/>') +
        p("The Storm", '<w:pStyle w:val="Heading2"/>') +
        `<w:p><w:r><w:t xml:space="preserve">Plain </w:t></w:r>` +
        `<w:r><w:rPr><w:b/></w:rPr><w:t>bo</w:t></w:r><w:r><w:rPr><w:b w:val="true"/></w:rPr><w:t>ld</w:t></w:r>` +
        `<w:r><w:rPr><w:b w:val="0"/><w:i w:val="false"/></w:rPr><w:t xml:space="preserve"> not </w:t></w:r>` +
        `<w:r><w:rPr><w:b/><w:i/></w:rPr><w:t>both</w:t></w:r>` +
        `<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>u</w:t></w:r><w:r><w:rPr><w:u w:val="none"/></w:rPr><w:t>n</w:t></w:r>` +
        `<w:r><w:rPr><w:strike/></w:rPr><w:t>s</w:t></w:r>` +
        `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="subscript"/></w:rPr><w:t>3</w:t></w:r>` +
        `<w:r><w:br/><w:t>next</w:t><w:tab/><w:t>tab &lt;&amp;&gt;</w:t><w:br w:type="page"/><w:noBreakHyphen/></w:r></w:p>` +
        p("") +
        p("Quoted", '<w:pStyle w:val="Quote"/>') +
        p("* * *") +
        p("***") +
        p("#"),
    );
    expect(body).toBe(
      "<h1>Chapter One</h1><h2>The Storm</h2>" +
        "<p>Plain <strong>bold</strong> not <strong><em>both</em></strong><u>u</u>n<s>s</s><sup>2</sup><sub>3</sub><br/>next\ttab &lt;&amp;&gt;\u2011</p>" +
        "<blockquote><p>Quoted</p></blockquote><hr/><hr/><hr/>",
    );
    expect(await cleanMarkup(body)).toBe(body);
  });

  it("nests bulleted and numbered lists by what the numbering says", async () => {
    const item = (text: string, numId: number, level: number) =>
      p(text, `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`);
    const numbering =
      `<w:numbering ${W}>` +
      `<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>` +
      `<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum>` +
      `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
    const body = await word(
      item("a", 1, 0) +
        item("a1", 1, 1) +
        item("a2", 1, 1) +
        item("b", 1, 0) +
        item("one", 2, 0) +
        item("one-a", 2, 1) +
        p("After") +
        p("styled", '<w:pStyle w:val="ListBullet"/>') +
        p("deeper", '<w:pStyle w:val="ListNumber2"/>') +
        p("off", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr>'),
      { "word/numbering.xml": numbering },
    );
    expect(body).toBe(
      "<ul><li>a<ul><li>a1</li><li>a2</li></ul></li><li>b</li></ul>" +
        "<ol><li>one<ol><li>one-a</li></ol></li></ol>" +
        "<p>After</p><ul><li>styled<ol><li>deeper</li></ol></li></ul><p>off</p>",
    );
  });

  it("keeps a link to the web and drops any other", async () => {
    const body = await word(
      `<w:p><w:hyperlink r:id="rId1"><w:r><w:rPr><w:i/></w:rPr><w:t>site</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>!</w:t></w:r></w:hyperlink>` +
        `<w:hyperlink r:id="rId2"><w:r><w:t>script</w:t></w:r></w:hyperlink>` +
        `<w:hyperlink w:anchor="bookmark"><w:r><w:t>inside</w:t></w:r></w:hyperlink>` +
        `<w:hyperlink r:id="rId3"><w:r><w:t>file</w:t></w:r></w:hyperlink></w:p>`,
      {
        "word/_rels/document.xml.rels": rels(
          `<Relationship Id="rId1" Target="https://example.com/?a=1&amp;b=2" TargetMode="External"/>` +
            `<Relationship Id="rId2" Target="javascript:alert(1)" TargetMode="External"/>` +
            `<Relationship Id="rId3" Target="https://example.com/internal"/>`,
        ),
      },
    );
    expect(body).toBe(
      `<p><a href="https://example.com/?a=1&amp;b=2"><em>site!</em></a>scriptinsidefile</p>`,
    );
  });

  it("keeps a picture stored in the file, with its description, and refuses any other", async () => {
    const drawing = (id: string, descr: string) =>
      `<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture 1" descr="${descr}"/><a:graphic><a:graphicData><a:blip r:embed="${id}"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    const parts = {
      "word/media/image1.png": Buffer.from(PNG, "base64"),
      "word/media/image4.JPG": Buffer.from(PNG, "base64"),
      "word/media/image3.emf": Buffer.from("x"),
      "word/_rels/document.xml.rels": rels(
        // A target may step up and back down.
        `<Relationship Id="rId1" Target="../word/./media/image1.png"/>` +
          `<Relationship Id="rId2" Target="https://tracker.example/p.png" TargetMode="External"/>` +
          `<Relationship Id="rId3" Target="media/image3.emf"/>` +
          `<Relationship Id="rId4" Target="/word/media/image4.JPG"/>`,
      ),
    };
    const body = await word(
      p("Look:") +
        drawing("rId1", "A &quot;map&quot;") +
        `<w:p><w:r><w:pict><v:shape><v:imagedata r:id="rId4" o:title="old"/></v:shape></w:pict></w:r></w:p>` +
        `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:docPr descr="chosen"/><a:blip r:embed="rId1"/></w:drawing></mc:Choice><mc:Fallback><w:pict><v:imagedata r:id="rId1"/></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`,
      parts,
    );
    expect(body).toBe(
      `<p>Look:</p><p><img src="${PICTURE}" alt="A &quot;map&quot;"/></p>` +
        `<p><img src="data:image/jpeg;base64,${PNG}" alt="old"/></p>` +
        `<p><img src="${PICTURE}" alt="chosen"/></p>`,
    );
    expect(await refusal(word(drawing("rId2", "remote"), parts))).toMatch(/another site/);
    expect(await refusal(word(drawing("rId3", "vector"), parts))).toMatch(
      /PNG, JPEG, GIF, or WebP/,
    );
  });

  it("puts footnotes and endnotes at the end, numbered in the order the text cites them", async () => {
    const body = await word(
      `<w:p><w:r><w:t>First</w:t></w:r><w:r><w:endnoteReference w:id="2"/></w:r><w:r><w:t xml:space="preserve"> second</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:footnoteReference w:id="99"/></w:r></w:p>`,
      {
        "word/footnotes.xml": `<w:footnotes ${W}><w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>A foot.</w:t></w:r></w:p></w:footnote></w:footnotes>`,
        "word/endnotes.xml": `<w:endnotes ${W}><w:endnote w:id="2"><w:p><w:r><w:endnoteRef/></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>An end.</w:t></w:r></w:p></w:endnote></w:endnotes>`,
      },
    );
    expect(body).toBe(
      `<p>First<sup><a href="#note-1" id="note-ref-1">1</a></sup> second<sup><a href="#note-2" id="note-ref-2">2</a></sup></p>` +
        `<aside><ol><li id="note-1"><p><em>An end.</em></p> <a href="#note-ref-1">\u21a9</a></li>` +
        `<li id="note-2"><p>A foot.</p> <a href="#note-ref-2">\u21a9</a></li></ol></aside>`,
    );
  });

  it("reads tables, keeps tracked insertions and drops deletions, comments and field codes", async () => {
    const body = await word(
      `<w:tbl><w:tblPr/><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p("wide")}</w:tc></w:tr><w:tr><w:tc>${p("a")}</w:tc><w:tc>${p("")}</w:tc></w:tr></w:tbl>` +
        `<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>Kept</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>` +
        `<w:del w:id="1"><w:r><w:delText> deleted</w:delText></w:r></w:del><w:ins w:id="2"><w:r><w:t xml:space="preserve"> inserted</w:t></w:r></w:ins>` +
        `<w:moveFrom><w:r><w:t> gone</w:t></w:r></w:moveFrom><w:moveTo><w:r><w:t xml:space="preserve"> moved</w:t></w:r></w:moveTo>` +
        `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>` +
        `<w:sdt><w:sdtContent><w:r><w:t xml:space="preserve"> control</w:t></w:r></w:sdtContent></w:sdt></w:p>` +
        `<w:sdt><w:sdtContent>${p("block control")}</w:sdtContent></w:sdt>`,
    );
    expect(body).toBe(
      `<table><tr><td colspan="2"><p>wide</p></td></tr><tr><td><p>a</p></td><td></td></tr></table>` +
        `<p>Kept inserted moved control</p><p>block control</p>`,
    );
  });

  it("cannot be used to carry markup in: Word's text is text", async () => {
    const body = await word(
      p("&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;"),
    );
    expect(body).toBe(
      "<p>&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;</p>",
    );
  });

  it("refuses what is not a Word file it can open, in a sentence", async () => {
    const bytes = (b: Uint8Array) =>
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const send = (b: ArrayBuffer) => refusal(chapterBody({ format: "docx", bytes: b }));
    expect(await send(bytes(new TextEncoder().encode("just text")))).toMatch(/not a Word document/);
    expect(
      await send(bytes(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))),
    ).toMatch(/password, or is an older \.doc/);
    expect(await send(new ArrayBuffer(DOCX_MAX_BYTES + 1))).toMatch(/over 10 MB/);
    const other = new JSZip();
    other.file("mimetype", "application/epub+zip");
    expect(await send(await other.generateAsync({ type: "arraybuffer" }))).toMatch(
      /not a Word document/,
    );
    expect(await send(await docx(p("")))).toBe("This chapter has no text.");
    // 61 MB of zeros packs to a few KB: the directory's sizes stop it before anything is inflated.
    const bomb = new JSZip();
    bomb.file("word/document.xml", `<w:document ${W}><w:body>${p("x")}</w:body></w:document>`);
    bomb.file("word/media/big.bin", new Uint8Array(61 * 1024 * 1024));
    const packed = await bomb.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
    expect(packed.byteLength).toBeLessThan(DOCX_MAX_BYTES);
    expect(await send(packed)).toMatch(/too large once opened/);
  });
});

describe("the stored file", () => {
  it("is a well-formed XHTML document that gives its body back unchanged", async () => {
    const body = await html(
      `<h2>One</h2><p>A <em>b</em> &amp; c<br>d</p><img src="${PICTURE}" alt="x">`,
    );
    const document = chapterDocument({ title: 'Storm & "Calm" <1>', language: "en-GB", body });
    expect(chapterBodyOf(document)).toBe(body);
    expect(await cleanMarkup(document)).toBe(document);
    expect(document.startsWith('<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n')).toBe(
      true,
    );

    // Read strictly, as the reader's XML parser does: every tag that opens closes, in order.
    const names: string[] = [];
    const tags = document.replace(/<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/g, "").match(/<[^>]+>/g) ?? [];
    for (const tag of tags) {
      if (tag.endsWith("/>")) continue;
      const name = /^<\/?([\w:]+)/.exec(tag)![1];
      if (tag.startsWith("</")) expect(names.pop()).toBe(name);
      else names.push(name);
    }
    expect(names).toEqual([]);
    expect(document).not.toMatch(/&(?!amp;|lt;|gt;|quot;|#)/);

    const root = parseDocument(document, { xmlMode: true }).children.find(
      (n) => "attribs" in n,
    ) as unknown as {
      name: string;
      attribs: Record<string, string>;
      children: { name?: string; children?: { name?: string; children?: { data?: string }[] }[] }[];
    };
    expect(root.name).toBe("html");
    expect(root.attribs).toEqual({
      xmlns: "http://www.w3.org/1999/xhtml",
      "xmlns:epub": "http://www.idpf.org/2007/ops",
      lang: "en-GB",
      "xml:lang": "en-GB",
    });
    const [head, bodyEl] = root.children.filter((c) => c.name);
    expect(head.name).toBe("head");
    expect(head.children?.find((c) => c.name === "title")?.children?.[0].data).toBe(
      'Storm & "Calm" <1>',
    );
    expect(bodyEl.name).toBe("body");
    expect(bodyEl.children?.filter((c) => c.name).map((c) => c.name)).toEqual(["h2", "p", "img"]);
  });

  it("falls back to English for a language that is not a tag", () => {
    expect(chapterDocument({ title: "T", language: 'en" onload="x', body: "<p>a</p>" })).toContain(
      'lang="en" xml:lang="en"',
    );
  });

  it("gives back a body that itself mentions a body tag in its text", async () => {
    const body = await html("<p>&lt;body&gt;\n&lt;/body&gt; and\n</p>");
    expect(chapterBodyOf(chapterDocument({ title: "T", language: "en", body }))).toBe(body);
  });
});
