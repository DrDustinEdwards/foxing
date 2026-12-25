// A writer's chapter, from Markdown, HTML or a Word file, as the one cleaned XHTML file a release stores. Other people open
// this file, so nothing of the writer's markup is trusted: every source ends in the same fixed list of plain tags, no styles,
// no scripts, and no picture that is not inside the file itself. cleanBookMarkup runs last, as for every book file.
import { render } from "@drdustinedwards/site-helpers/render/nomath";
import { parseDocument } from "htmlparser2";
import { cleanBookMarkup } from "./epub-clean";
import { BookFileError, openZip, UNREADABLE, type Zip } from "./zip";
import { domainErrors } from "./errors";

export const CHAPTER_MAX_BYTES = 2 * 1024 * 1024; // cleaned body, UTF-8
export const DOCX_MAX_BYTES = 10 * 1024 * 1024;
const DOCX_UNPACKED_MAX_BYTES = 60 * 1024 * 1024;

export type ChapterSource =
  | { format: "markdown" | "html"; content: string }
  | { format: "docx"; bytes: ArrayBuffer };

type Node = ReturnType<typeof parseDocument>["children"][number];
type Element = Extract<Node, { attribs: Record<string, string> }>;

const refuse = (message: string) => domainErrors.validation(message);

// Cleaning

const KEEP = new Set(
  (
    "p h1 h2 h3 h4 h5 h6 em strong i b u s sub sup small blockquote q cite abbr ul ol li dl dt dd br hr a img figure " +
    "figcaption table thead tbody tfoot tr th td caption pre code span div section aside"
  ).split(" "),
);
const DROP = new Set(
  "script style link iframe object embed form video audio svg math template noscript head title meta".split(
    " ",
  ),
);
const VOID = new Set(["br", "hr", "img"]);
const PICTURE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;
const REMOTE_PICTURE =
  "A picture here is linked from another site. Put the picture in the file itself.";
const MISSING_PICTURE = "A picture here is not in the file. Put the picture in the file itself.";
const OTHER_PICTURE =
  "A picture here is of a kind Foxing cannot show. Save it as a PNG, JPEG, GIF, or WebP.";
/** Why a picture's address is no picture of the chapter's own. */
const pictureRefusal = (src: string) =>
  refuse(
    /^\s*data:/i.test(src)
      ? OTHER_PICTURE
      : /^\s*(?:[a-z][\w+.-]*:|\/\/)/i.test(src)
        ? REMOTE_PICTURE
        : MISSING_PICTURE,
  );

const NUMBER = /^\d{1,5}$/;
const ATTRIBUTES: Record<string, (value: string, tag: string) => boolean> = {
  href: (v, tag) => tag === "a" && /^(?:https?:|mailto:|#)/i.test(v.trim()),
  src: (_v, tag) => tag === "img", // checked in clean(): a picture not in the file refuses the chapter
  alt: (_v, tag) => tag === "img",
  width: (v, tag) => tag === "img" && NUMBER.test(v),
  height: (v, tag) => tag === "img" && NUMBER.test(v),
  id: (v) => /^[a-z][\w.:-]*$/i.test(v),
  lang: (v) => /^[a-z0-9-]{1,35}$/i.test(v),
  dir: (v) => /^(?:ltr|rtl|auto)$/i.test(v),
  title: () => true,
  colspan: (v, tag) => (tag === "td" || tag === "th") && NUMBER.test(v),
  rowspan: (v, tag) => (tag === "td" || tag === "th") && NUMBER.test(v),
  start: (v, tag) => tag === "ol" && NUMBER.test(v),
};

export const escapeText = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export const escapeAttribute = (s: string) => escapeText(s).replaceAll('"', "&quot;");

/** HTML of any kind in, the allowed tags out as well-formed XHTML. `seen` turns true once there is something for a reader to see. */
function clean(nodes: Node[], seen: { any: boolean }): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "text") {
      seen.any ||= /\S/.test(node.data);
      out += escapeText(node.data);
      continue;
    }
    if (!("attribs" in node)) continue; // comments, doctype, CDATA
    const tag = node.name.toLowerCase();
    // Prelum's "#" link beside each heading is page furniture, not the writer's text.
    if (DROP.has(tag) || /\bheading-anchor\b/.test(node.attribs.class ?? "")) continue;
    const inner = () => clean(node.children as Node[], seen);
    if (!KEEP.has(tag)) {
      out += inner();
      continue;
    }
    if (tag === "img") {
      const { src = "", srcset } = node.attribs;
      if (srcset !== undefined) throw refuse(REMOTE_PICTURE);
      if (!PICTURE.test(src)) throw pictureRefusal(src);
      seen.any = true;
    }
    let open = `<${tag}`;
    for (const [name, value] of Object.entries(node.attribs)) {
      if (ATTRIBUTES[name.toLowerCase()]?.(value, tag))
        open += ` ${name.toLowerCase()}="${escapeAttribute(tag === "img" && name === "src" ? value.replace(/\s+/g, "") : value)}"`;
    }
    if (tag === "img" && node.attribs.alt === undefined) open += ' alt=""';
    out += VOID.has(tag) ? `${open}/>` : `${open}>${inner()}</${tag}>`;
  }
  return out;
}

/** A file's pieces as one. */
export async function heldBytes(chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>) {
  const parts: Uint8Array[] = [];
  for await (const chunk of chunks) parts.push(chunk);
  return Buffer.concat(parts);
}

/** cleanBookMarkup over a text held whole. */
export const cleanMarkup = async (markup: string): Promise<string> =>
  (await heldBytes(cleanBookMarkup([new TextEncoder().encode(markup)]))).toString("utf-8");

async function cleanBody(html: string): Promise<string> {
  const seen = { any: false };
  const body = (await cleanMarkup(clean(parseDocument(html).children, seen))).trim();
  if (!seen.any) throw refuse("This chapter has no text.");
  if (new TextEncoder().encode(body).byteLength > CHAPTER_MAX_BYTES)
    throw refuse(
      "This chapter is over 2 MB. Split it in two, or make its pictures smaller before adding them.",
    );
  return body;
}

// Markdown

/** Prelum refuses a data: picture, the only kind a chapter may hold, so each is taken out before the render and put back after. */
async function markdownHtml(content: string): Promise<string> {
  // Prelum drops a typed <img> without a word, so a linked one is refused here, as it is everywhere else.
  const prose = content.replace(/(`{3,}|~{3,})[\s\S]*?(?:\1|$)|(`+)[^`][\s\S]*?\2/g, "");
  const linked = /<img\b[^>]*\ssrc\s*=\s*(?!["']?data:)["']?([^"'\s>]*)/i.exec(prose);
  if (linked) throw pictureRefusal(linked[1]);
  const pictures: string[] = [];
  const marker = `fxpicture${crypto.randomUUID().replaceAll("-", "")}x`;
  const body = content.replace(
    /!\[([^\]]*)\]\(\s*(data:image\/[^)\s]+)\s*\)/g,
    (_all, alt: string, src: string) => {
      pictures.push(
        `<img src="${escapeAttribute(src)}" alt="${escapeAttribute(alt === '""' ? "" : alt)}">`,
      );
      return `${marker}${pictures.length - 1}x`;
    },
  );
  let html: string;
  try {
    ({ html } = await render({
      file: "This chapter",
      body,
      resolveImage: async () => null,
      options: { maxBytes: CHAPTER_MAX_BYTES },
    }));
  } catch (err) {
    if (err instanceof Error && err.name === "ContentError") throw refuse(err.message);
    throw err;
  }
  return html.replace(new RegExp(`${marker}(\\d+)x`, "g"), (_all, i: string) => pictures[+i] ?? "");
}

// Word (WordprocessingML, ECMA-376 part 1 chapter 17). The file's own XML is read, never run through Word's styles: only what
// a paragraph or run says of itself, and the standard style ids, decide the markup.

type Xml = Element;
const kids = (el: Xml | undefined, name?: string): Xml[] =>
  (el?.children ?? []).filter(
    (c): c is Xml => "attribs" in c && (name === undefined || c.name === name),
  );
const kid = (el: Xml | undefined, name: string): Xml | undefined => kids(el, name)[0];
function find(el: Xml | undefined, name: string): Xml | undefined {
  for (const c of kids(el)) {
    const hit = c.name === name ? c : find(c, name);
    if (hit) return hit;
  }
  return undefined;
}
const textOf = (el: Xml): string =>
  el.children.map((c) => (c.type === "text" ? c.data : "attribs" in c ? textOf(c) : "")).join("");
/** A toggle such as <w:b/>: present means on unless it says 0 or false. */
const on = (el: Xml | undefined): boolean =>
  !!el && !/^(?:0|false|none)$/.test(el.attribs["w:val"] ?? "");

const PICTURE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
};

/** A ZIP held whole in memory, refused past `maxBytes` once opened. */
export function openZipBytes(bytes: ArrayBuffer, maxBytes: number): Promise<Zip> {
  const held = new Uint8Array(bytes);
  return openZip(
    { size: held.length, read: async (offset, length) => held.subarray(offset, offset + length) },
    { files: 5000, fileBytes: maxBytes, totalBytes: maxBytes },
  );
}

async function docxHtml(bytes: ArrayBuffer): Promise<string> {
  const NOT_DOCX = "That file is not a Word document. Save it as .docx and send it again.";
  if (bytes.byteLength > DOCX_MAX_BYTES) throw refuse("That Word file is over 10 MB.");
  const head = new Uint8Array(bytes.slice(0, 4));
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0)
    throw refuse(
      "That file has a password, or is an older .doc file. Save it as .docx with no password and send it again.",
    );
  let zip: Zip;
  try {
    zip = await openZipBytes(bytes, DOCX_UNPACKED_MAX_BYTES);
  } catch (err) {
    throw refuse(
      err instanceof BookFileError && err.message !== UNREADABLE
        ? "That Word file is too large once opened."
        : NOT_DOCX,
    );
  }
  const file = async (path: string) => {
    const entry = zip.entries.get(path);
    return entry ? heldBytes(zip.read(entry)) : undefined;
  };

  const part = async (path: string): Promise<Xml | undefined> => {
    const text = (await file(path))?.toString("utf-8");
    return text === undefined
      ? undefined
      : kids(parseDocument(text, { xmlMode: true }) as unknown as Xml)[0];
  };
  const document = await part("word/document.xml");
  if (!document) throw refuse(NOT_DOCX);

  const targets = new Map<string, { target: string; external: boolean }>();
  for (const rel of kids(await part("word/_rels/document.xml.rels"), "Relationship"))
    targets.set(rel.attribs.Id, {
      target: rel.attribs.Target ?? "",
      external: rel.attribs.TargetMode === "External",
    });

  // numId -> level -> bulleted or numbered
  const numbering = await part("word/numbering.xml");
  const abstracts = new Map(
    kids(numbering, "w:abstractNum").map((a) => [
      a.attribs["w:abstractNumId"],
      new Map(
        kids(a, "w:lvl").map((l) => [
          l.attribs["w:ilvl"],
          kid(l, "w:numFmt")?.attribs["w:val"] === "bullet",
        ]),
      ),
    ]),
  );
  const lists = new Map(
    kids(numbering, "w:num").map((n) => [
      n.attribs["w:numId"],
      abstracts.get(kid(n, "w:abstractNumId")?.attribs["w:val"] ?? ""),
    ]),
  );

  const notes = {
    footnote: new Map(
      kids(await part("word/footnotes.xml"), "w:footnote").map((n) => [n.attribs["w:id"], n]),
    ),
    endnote: new Map(
      kids(await part("word/endnotes.xml"), "w:endnote").map((n) => [n.attribs["w:id"], n]),
    ),
  };
  const cited: Xml[] = [];

  /** A picture the chapter cannot carry refuses it, as in the other formats. A drawing with no picture in it (a shape) is nothing. */
  async function picture(relId: string | undefined, alt: string): Promise<string> {
    if (!relId) return "";
    const rel = targets.get(relId);
    if (rel?.external) throw refuse(REMOTE_PICTURE);
    // A target is a place in the file, from its root or beside the document, and may step up with "../".
    const steps: string[] = [];
    for (const step of (rel?.target.startsWith("/") ? rel.target : `word/${rel?.target}`).split(
      "/",
    ))
      if (step === "..") steps.pop();
      else if (step && step !== ".") steps.push(step);
    const path = steps.join("/");
    const data = (await file(path))?.toString("base64");
    if (!data) throw refuse(MISSING_PICTURE);
    const type = PICTURE_TYPES[path.split(".").pop()?.toLowerCase() ?? ""];
    if (!type) throw refuse(OTHER_PICTURE);
    return `<img src="data:${type};base64,${data}" alt="${escapeAttribute(alt)}">`;
  }

  type Piece = { html: string; marks: string; href: string };

  async function runPieces(run: Xml, href: string): Promise<Piece[]> {
    const props = kid(run, "w:rPr");
    const vertical = kid(props, "w:vertAlign")?.attribs["w:val"];
    const marks = [
      on(kid(props, "w:b")) && "strong",
      on(kid(props, "w:i")) && "em",
      on(kid(props, "w:u")) && "u",
      (on(kid(props, "w:strike")) || on(kid(props, "w:dstrike"))) && "s",
      vertical === "superscript" && "sup",
      vertical === "subscript" && "sub",
    ]
      .filter(Boolean)
      .join(" ");
    const pieces: Piece[] = [];
    const add = (html: string, as = marks) => html && pieces.push({ html, marks: as, href });
    for (const c of kids(run)) {
      if (c.name === "w:t") add(escapeText(textOf(c)));
      else if (c.name === "w:tab") add("\t");
      else if (c.name === "w:noBreakHyphen") add("\u2011");
      else if (c.name === "w:cr" || (c.name === "w:br" && !c.attribs["w:type"])) add("<br>");
      else if (c.name === "w:drawing") {
        const image = find(c, "a:blip")?.attribs;
        add(
          await picture(
            image?.["r:embed"] || image?.["r:link"],
            find(c, "wp:docPr")?.attribs.descr ?? "",
          ),
          "",
        );
      } else if (c.name === "w:pict") {
        const image = find(c, "v:imagedata");
        add(await picture(image?.attribs["r:id"], image?.attribs["o:title"] ?? ""), "");
      } else if (c.name === "w:footnoteReference" || c.name === "w:endnoteReference") {
        const note = notes[c.name === "w:footnoteReference" ? "footnote" : "endnote"].get(
          c.attribs["w:id"],
        );
        if (!note) continue;
        const n = cited.push(note);
        pieces.push({
          html: `<sup><a href="#note-${n}" id="note-ref-${n}">${n}</a></sup>`,
          marks: "",
          href: "",
        });
      } else if (c.name === "mc:AlternateContent")
        pieces.push(...(await runPieces(kid(c, "mc:Choice") ?? c, href)));
    }
    return pieces;
  }

  /** What sits in a paragraph, in order. Deleted text, comments and field codes are not among the names read, so they go. */
  async function inline(el: Xml, href = ""): Promise<Piece[]> {
    const pieces: Piece[] = [];
    for (const c of kids(el)) {
      if (c.name === "w:r") pieces.push(...(await runPieces(c, href)));
      else if (c.name === "w:hyperlink") {
        const rel = targets.get(c.attribs["r:id"] ?? "");
        const to = rel?.external && /^https?:/i.test(rel.target) ? rel.target : "";
        pieces.push(...(await inline(c, to)));
      } else if (
        ["w:ins", "w:moveTo", "w:smartTag", "w:sdt", "w:sdtContent", "w:fldSimple"].includes(c.name)
      )
        pieces.push(...(await inline(c, href)));
    }
    return pieces;
  }

  /** Word cuts one phrase into many runs; neighbors with the same marks and link become one element. */
  function join(pieces: Piece[]): string {
    let out = "";
    for (let i = 0; i < pieces.length;) {
      const { href } = pieces[i];
      let linked = "";
      while (i < pieces.length && pieces[i].href === href) {
        const { marks } = pieces[i];
        let same = "";
        for (; i < pieces.length && pieces[i].href === href && pieces[i].marks === marks; i++)
          same += pieces[i].html;
        linked += marks
          .split(" ")
          .filter(Boolean)
          .reduceRight((html, tag) => `<${tag}>${html}</${tag}>`, same);
      }
      out += href ? `<a href="${escapeAttribute(href)}">${linked}</a>` : linked;
    }
    return out;
  }

  async function blocks(container: Xml): Promise<string> {
    let out = "";
    const open: string[] = []; // the lists a paragraph sits in, outermost first
    const closeTo = (depth: number) => {
      while (open.length > depth) out += `</li></${open.pop()}>`;
    };
    for (const c of kids(container)) {
      if (["w:sdt", "w:sdtContent", "w:ins"].includes(c.name)) {
        closeTo(0);
        out += await blocks(c);
        continue;
      }
      if (c.name === "w:tbl") {
        closeTo(0);
        out += "<table>";
        for (const row of kids(c, "w:tr")) {
          out += "<tr>";
          for (const cell of kids(row, "w:tc")) {
            const span = kid(kid(cell, "w:tcPr"), "w:gridSpan")?.attribs["w:val"];
            out += `<td${span && span !== "1" ? ` colspan="${escapeAttribute(span)}"` : ""}>${await blocks(cell)}</td>`;
          }
          out += "</tr>";
        }
        out += "</table>";
        continue;
      }
      if (c.name !== "w:p") continue;
      const props = kid(c, "w:pPr");
      const html = join(await inline(c));
      const plain = html.replace(/<[^>]+>/g, "").trim();
      if (!plain && !html.includes("<img")) continue;
      const style = kid(props, "w:pStyle")?.attribs["w:val"] ?? "";

      // A list item says so itself (w:numPr), or by one of Word's list styles.
      const numPr = kid(props, "w:numPr");
      const numId = kid(numPr, "w:numId")?.attribs["w:val"];
      const styled = /^List(Bullet|Number)(\d?)$/.exec(style);
      let list: { tag: string; level: number } | null = null;
      if (numPr && numId && numId !== "0") {
        const level = kid(numPr, "w:ilvl")?.attribs["w:val"] ?? "0";
        list = { tag: lists.get(numId)?.get(level) === false ? "ol" : "ul", level: +level || 0 };
      } else if (styled)
        list = { tag: styled[1] === "Bullet" ? "ul" : "ol", level: styled[2] ? +styled[2] - 1 : 0 };
      if (list) {
        const depth = Math.min(list.level, open.length) + 1;
        closeTo(depth);
        if (open.length === depth && open[depth - 1] !== list.tag) closeTo(depth - 1);
        if (open.length === depth) out += "</li><li>";
        else {
          open.push(list.tag);
          out += `<${list.tag}><li>`;
        }
        out += html;
        continue;
      }
      closeTo(0);

      const heading = /^Heading([1-6])$/.exec(style);
      if (/^(?:\*\s*\*\s*\*|#)$/.test(plain)) out += "<hr>";
      else if (style === "Title") out += `<h1>${html}</h1>`;
      else if (heading) out += `<h${heading[1]}>${html}</h${heading[1]}>`;
      else if (style === "Quote" || style === "IntenseQuote")
        out += `<blockquote><p>${html}</p></blockquote>`;
      else out += `<p>${html}</p>`;
    }
    closeTo(0);
    return out;
  }

  let html = await blocks(kid(document, "w:body") ?? document);
  // A note may cite another, so the list grows while it is written.
  let asides = "";
  for (let n = 0; n < cited.length; n++)
    asides += `<li id="note-${n + 1}">${await blocks(cited[n])} <a href="#note-ref-${n + 1}">\u21a9</a></li>`;
  if (asides) html += `<aside><ol>${asides}</ol></aside>`;
  return html;
}

// The stored file

export async function chapterBody(source: ChapterSource): Promise<string> {
  if (source.format === "docx") return cleanBody(await docxHtml(source.bytes));
  if (new TextEncoder().encode(source.content).byteLength > CHAPTER_MAX_BYTES * 2)
    throw refuse("This chapter is too long. Split it in two.");
  return cleanBody(
    source.format === "markdown" ? await markdownHtml(source.content) : source.content,
  );
}

export function chapterDocument(input: { title: string; language: string; body: string }): string {
  const language = /^[a-z0-9-]{1,35}$/i.test(input.language) ? input.language : "en";
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${language}" xml:lang="${language}">\n` +
    `<head><meta charset="utf-8"/><title>${escapeText(input.title)}</title></head>\n` +
    `<body>\n${input.body}\n</body>\n</html>\n`
  );
}

/** A stored body cannot hold a body tag of its own, so the first opening and the last closing are the document's, an imported one's too. */
export const chapterBodyOf = (document: string): string =>
  /<body\b[^>]*>\n?([\s\S]*?)\n?<\/body>\s*<\/html>\s*$/.exec(document)?.[1] ?? "";
