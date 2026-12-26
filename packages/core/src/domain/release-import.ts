// An EPUB brought in as a release: one XHTML document per chapter, so each can open on its own date. Which places are chapters is
// extractChapters' answer, the same as for any book. A chapter that starts inside a file splits that file at the element carrying the
// id: the open elements are closed in the piece before and opened again in the piece after. Text ahead of the first chapter joins it,
// and a file no chapter starts in joins the chapter before. Pictures, fonts and stylesheets keep their archive paths under res/, and
// every link is rewritten to match; a picture on another site is dropped, since other people open the file. Links between chapters are
// written `ch-{{n}}.xhtml`, n being the chapter's place in the returned list: the caller gives each chapter its id and calls
// placeChapterIds.
import { decodeHTML } from "entities";
import { Parser } from "htmlparser2";
import { extractChapters } from "./epub-chapters";
import { explodeEpub } from "./epub-explode";
import { archivePath, localName as local, readPackage, urlPath } from "./epub-package";
import {
  cleanMarkup,
  escapeAttribute as escAttr,
  escapeText as escText,
  heldBytes,
  openZipBytes,
} from "./release-text";
import { refuseDrm } from "./book-open";

export interface ImportedRelease {
  title: string;
  author: string | null;
  language: string;
  chapters: { title: string; isBody: boolean; document: string }[];
  /** Keyed `res/<archive path>`. */
  resources: Map<string, Uint8Array>;
  resourceTypes: Map<string, string>;
  coverPath: string | null;
}

const XHTML = "application/xhtml+xml";
const VOID = new Set(["area", "br", "col", "hr", "img", "input", "link", "meta", "source", "wbr"]);
// Marks a link between documents until every chapter's place is known. Neither character can be in XML.
const MARK = "\u0001";
const SEP = "\u0002";

/** A relative reference as an archive path and its fragment; null for one that cannot be read. */
function resolve(fromFile: string, ref: string): { path: string; fragment: string } | null {
  const hash = ref.indexOf("#");
  try {
    const fragment = hash < 0 ? "" : decodeURIComponent(ref.slice(hash + 1));
    const raw = (hash < 0 ? ref : ref.slice(0, hash)).split("?")[0];
    return { path: raw ? archivePath(fromFile, decodeURIComponent(raw)) : fromFile, fragment };
  } catch {
    return null;
  }
}

type Resources = Map<string, Uint8Array>;

/** A reference from one of the book's files to a resource it carries, as written from a chapter; null for anything else. */
function assetUrl(resources: Resources, file: string, ref: string): string | null {
  if (ref.startsWith("#") || /^data:/i.test(ref)) return ref;
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith("//")) return null;
  const to = resolve(file, ref);
  if (!to || !resources.has(`res/${to.path}`)) return null;
  return urlPath(`res/${to.path}`) + (to.fragment ? `#${encodeURIComponent(to.fragment)}` : "");
}

/** A stylesheet with every address in it pointed at the book's own files: another site would learn who opens the book. */
const cleanCss = (css: string, address: (ref: string) => string | null) =>
  css
    // An @import may name its sheet as a plain string; as url() it is read with the rest.
    .replace(/(@import\s+)(["'])([^"']*)\2/gi, '$1url("$3")')
    .replace(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi, (_m, _q, ref: string) => {
      const to = address(ref.trim());
      return to ? `url("${to}")` : "none";
    });

interface Chapter {
  title: string;
  isBody: boolean;
  out: string[];
  bodyAttrs: string;
  sheets: Set<string>;
  styles: string[];
  namespaces: Map<string, string>;
  hasContent: boolean;
  wrapperOpen: boolean;
  files: Set<string>;
}

/** What the files of one book share while they are read in order: the chapter being written, and where each file and id went. */
interface Book {
  at: { cur: Chapter | null };
  /** Text ahead of any chapter is the first one's. */
  first: Chapter;
  inSpine: Set<string>;
  resources: Resources;
  /** Keyed "file#id". */
  idChapter: Map<string, Chapter>;
  fileChapter: Map<string, Chapter>;
}

/** Writes one file into the chapters it holds: `top` starts at its beginning, `splits` at the elements carrying their ids. */
function splitFile(
  { at, first, inSpine, resources, idChapter, fileChapter }: Book,
  file: string,
  source: string,
  top: Chapter | null,
  splits: Map<string, Chapter>,
) {
  const sheets: string[] = [];
  const styles: string[] = [];
  const namespaces = new Map<string, string>();
  let bodyAttrs = "";
  const hasBody = /<(?:[\w-]+:)?body[\s>]/i.test(source);
  let inBody = false;
  let depth = 0;
  let headStyle: string[] | null = null;
  let inCdata = false;
  // Elements open inside the body. `written` is false while the tag waits for the first real content of its piece.
  const open: {
    name: string;
    full: string;
    noId: string;
    anchor: string | null;
    written: boolean;
  }[] = [];

  const asset = (ref: string) => assetUrl(resources, file, ref);
  const cssUrls = (css: string) => cleanCss(css, asset);

  /** One attribute as written out, a link mark, or nothing when it is dropped. */
  const attribute = (tag: string, name: string, raw: string): string => {
    const value = decodeHTML(raw).replaceAll(MARK, "").replaceAll(SEP, "");
    const key = local(name);
    const plain = (v: string) => ` ${name}="${escAttr(v)}"`;
    if (key === "href" && (tag === "a" || tag === "area")) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return plain(value);
      const to = resolve(file, value);
      if (!to) return "";
      if (inSpine.has(to.path)) return `${MARK}${to.path}${SEP}${to.fragment}${MARK}`;
      const picture = asset(value);
      return picture ? plain(picture) : "";
    }
    if (key === "href" || key === "src" || key === "poster") {
      const to = asset(value);
      return to === null ? "" : plain(to);
    }
    if (key === "srcset") {
      const kept = value
        .split(",")
        .map((part) => part.trim().split(/\s+/))
        .map(([ref, ...size]) => [asset(ref ?? ""), ...size])
        .filter(([ref]) => ref)
        .map((part) => part.join(" "));
      return kept.length ? plain(kept.join(", ")) : "";
    }
    if (key === "style") return plain(cssUrls(value));
    return plain(value);
  };

  /** Brings this file into the chapter: a later file keeps its own body's class on a wrapper, and the open elements open again. */
  const join = (c: Chapter) => {
    if (c.files.has(file)) return;
    c.files.add(file);
    if (c.out.length) {
      c.out.push(`<div${bodyAttrs}>`);
      c.wrapperOpen = true;
    } else c.bodyAttrs = bodyAttrs;
    if (!fileChapter.has(file)) fileChapter.set(file, c);
    for (const s of sheets) c.sheets.add(s);
    for (const s of styles) if (!c.styles.includes(s)) c.styles.push(s);
    for (const [k, v] of namespaces) c.namespaces.set(k, v);
    for (const el of open) {
      c.out.push(`<${el.name}${el.written ? el.noId : el.full}>`);
      if (!el.written && el.anchor !== null && !idChapter.has(`${file}#${el.anchor}`))
        idChapter.set(`${file}#${el.anchor}`, c);
      el.written = true;
    }
  };
  /** Markup without content waits: no file joins a chapter until something is in it. Text ahead of the first chapter is the first's. */
  const write = (markup: string, content: boolean): boolean => {
    const c = (at.cur ??= first);
    if (!c.files.has(file)) {
      if (!content) return false;
      join(c);
    }
    c.out.push(markup);
    if (content) c.hasContent = true;
    return true;
  };
  const endPiece = () => {
    const c = at.cur;
    if (!c) return;
    if (c.files.has(file)) for (const el of [...open].reverse()) c.out.push(`</${el.name}>`);
    if (c.wrapperOpen) c.out.push("</div>");
    c.wrapperOpen = false;
  };

  new Parser(
    {
      onopentag(name, attrs) {
        const tag = local(name);
        depth++;
        if (!inBody) {
          if (depth === 1) {
            for (const [k, v] of Object.entries(attrs))
              if (k.startsWith("xmlns:")) namespaces.set(k, decodeHTML(v));
          }
          if (tag === "body" || (depth === 1 && !hasBody)) {
            inBody = true;
            if (tag === "body")
              for (const [k, v] of Object.entries(attrs))
                if (local(k) !== "id" && !local(k).startsWith("on"))
                  bodyAttrs += ` ${k}="${escAttr(decodeHTML(v))}"`;
            if (top) at.cur = top;
          } else if (tag === "link" && /stylesheet/i.test(attrs["rel"] ?? "") && attrs["href"]) {
            const to = asset(decodeHTML(attrs["href"]));
            if (to) sheets.push(to);
          } else if (tag === "style") headStyle = [];
          return;
        }
        const id = attrs["id"] ?? attrs["xml:id"];
        const anchor =
          id !== undefined
            ? decodeHTML(id)
            : tag === "a" && attrs["name"]
              ? decodeHTML(attrs["name"])
              : null;
        const starts = anchor === null ? undefined : splits.get(anchor);
        if (starts) {
          splits.delete(anchor!); // a repeated id splits once
          if (starts !== at.cur) {
            endPiece();
            at.cur = starts;
            join(starts);
          }
        }
        let full = "";
        let noId = "";
        for (const [k, v] of Object.entries(attrs)) {
          const written = attribute(tag, k, v);
          full += written;
          if (local(k) !== "id") noId += written;
        }
        const written = write(
          `<${name}${full}>`,
          tag === "img" || tag === "image" || tag === "svg",
        );
        if (written && anchor !== null && !idChapter.has(`${file}#${anchor}`))
          idChapter.set(`${file}#${anchor}`, at.cur!);
        open.push({ name, full, noId, anchor, written });
      },
      onclosetag(name) {
        depth--;
        if (!inBody) {
          if (headStyle && local(name) === "style") {
            styles.push(cssUrls(headStyle.join("")));
            headStyle = null;
          }
          return;
        }
        if (depth === 0 || (hasBody && local(name) === "body" && open.length === 0)) {
          endPiece();
          inBody = false;
          return;
        }
        const el = open.pop();
        if (!el?.written) return;
        // An element that cannot hold anything is written closed, so no reader takes <br> for an open one.
        const out = at.cur!.out;
        if (VOID.has(local(name)) && out.at(-1) === `<${el.name}${el.full}>`)
          out[out.length - 1] = `<${el.name}${el.full}/>`;
        else out.push(`</${name}>`);
      },
      oncdatastart() {
        inCdata = true;
      },
      oncdataend() {
        inCdata = false;
      },
      ontext(raw) {
        if (headStyle) return void headStyle.push(raw);
        if (!inBody) return;
        const value = (inCdata ? raw : decodeHTML(raw)).replaceAll(MARK, "").replaceAll(SEP, "");
        write(escText(value), /\S/.test(value));
      },
    },
    { xmlMode: true, decodeEntities: false, recognizeSelfClosing: true },
  ).end(source);
  if (inBody) endPiece(); // a file that ends with elements still open
}

/** Puts each chapter's id where splitEpub left its place in the list. */
export function placeChapterIds(document: string, ids: string[]): string {
  return document.replace(/ch-\{\{(\d+)\}\}\.xhtml/g, (whole, n: string) =>
    ids[Number(n)] ? `ch-${ids[Number(n)]}.xhtml` : whole,
  );
}

/**
 * Splits a DRM-free EPUB at its contents points into one XHTML document per chapter. Throws a BookFileError, worded for the
 * writer, past maxUnpackedBytes, for DRM and for a file that is not an EPUB; any other error is an unreadable file.
 */
export async function splitEpub(
  bytes: ArrayBuffer,
  maxUnpackedBytes: number,
): Promise<ImportedRelease> {
  const zip = await openZipBytes(bytes, maxUnpackedBytes);
  await refuseDrm(zip);
  const files = new Map<string, Awaited<ReturnType<typeof heldBytes>>>();
  const { manifest } = await explodeEpub(zip, async (path, _size, chunks) => {
    files.set(path, await heldBytes(chunks));
  });
  const text = (path: string) =>
    (files.get(path)?.toString("utf-8") ?? "").replace(
      // eslint-disable-next-line no-control-regex
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,
      "",
    );

  // A picture has no text to measure.
  const read = async (path: string) =>
    /\.(?:png|jpe?g|gif|webp|avif|svg)$/i.test(path) || !files.has(path) ? null : text(path);
  const pkg = await readPackage(read);
  // EPUB 3 marks the cover on its item; EPUB 2 names the item's id in a meta.
  const opf = text([...files.keys()].find((path) => path.endsWith(".opf")) ?? "");
  const oldCover = /<meta\b[^>]*\bname="cover"[^>]*>/
    .exec(opf)?.[0]
    .match(/\bcontent="([^"]*)"/)?.[1];
  const coverHref = (
    pkg.items.find((it) => it.properties.includes("cover-image")) ??
    pkg.items.find((it) => it.id === oldCover && it.type?.startsWith("image/"))
  )?.href;

  const resources = new Map<string, Uint8Array>();
  const resourceTypes = new Map<string, string>();
  const later: string[] = []; // documents outside the reading order (linear="no"), kept at the end
  for (const r of manifest.resources) {
    if (r.href === pkg.navHref || r.href === pkg.ncxHref) continue;
    const stored = files.get(r.href);
    if (!stored) continue;
    if (r.type === XHTML) later.push(r.href);
    else {
      resources.set(`res/${r.href}`, stored);
      resourceTypes.set(`res/${r.href}`, r.type);
    }
  }
  // A stylesheet's own addresses stay as written, from where it sits, when the book has the file.
  for (const [path, type] of resourceTypes)
    if (type === "text/css") {
      const sheet = path.slice("res/".length);
      const css = cleanCss(text(sheet), (ref) => (assetUrl(resources, sheet, ref) ? ref : null));
      resources.set(path, new TextEncoder().encode(css));
    }
  const reading = manifest.readingOrder.map((r) => r.href);
  const spine = [...reading, ...later];
  const inSpine = new Set(spine);
  const typeOf = new Map(manifest.readingOrder.map((r) => [r.href, r.type]));

  // One document per chapter, in extractChapters' order.
  const extracted = (await extractChapters(read)).chapters;
  const chapters: Chapter[] = extracted.map((c) => ({
    title: c.title,
    isBody: c.isBody,
    out: [],
    bodyAttrs: "",
    sheets: new Set(),
    styles: [],
    namespaces: new Map(),
    hasContent: false,
    wrapperOpen: false,
    files: new Set(),
  }));
  if (!chapters.length) throw new Error("no readable text");
  const idChapter = new Map<string, Chapter>();
  const fileChapter = new Map<string, Chapter>();
  const at: Book["at"] = { cur: null };
  const book: Book = { at, first: chapters[0], inSpine, resources, idChapter, fileChapter };

  for (const file of spine) {
    const type = typeOf.get(file) ?? XHTML;
    if (type.startsWith("image/")) {
      // A picture in the reading order (a cover page): shown as one.
      const stored = files.get(file);
      if (!stored) continue;
      resources.set(`res/${file}`, stored);
      resourceTypes.set(`res/${file}`, type);
      const starts = extracted.findIndex((e) => e.href === file);
      const c = (at.cur = chapters[starts] ?? at.cur ?? chapters[0]);
      c.out.push(`<p><img src="${escAttr(urlPath(`res/${file}`))}" alt=""/></p>`);
      c.hasContent = true;
      fileChapter.set(file, c);
      continue;
    }
    // The chapters that start in this file: at its top, or at the element carrying an id.
    let top: Chapter | null = null;
    const splits = new Map<string, Chapter>();
    extracted.forEach((e, i) => {
      if (e.href !== file) return;
      if (e.fragment === null) top = chapters[i];
      else splits.set(e.fragment, chapters[i]);
    });
    splitFile(book, file, text(file), top, splits);
    if (!fileChapter.has(file) && at.cur) fileChapter.set(file, at.cur);
  }

  if (!chapters.some((c) => c.hasContent)) throw new Error("no readable text");
  const place = new Map(chapters.map((c, i) => [c, i]));
  const language = manifest.metadata.language || "en";
  const documents = chapters.map(async (c) => {
    const body = c.out
      .join("")
      .replace(
        new RegExp(`${MARK}([^${SEP}]*)${SEP}([^${MARK}]*)${MARK}`, "g"),
        (_m, path: string, fragment: string) => {
          const exact = fragment ? idChapter.get(`${path}#${fragment}`) : undefined;
          const target = exact ?? fileChapter.get(path);
          const n = target ? place.get(target) : undefined;
          if (n === undefined) return "";
          return ` href="ch-{{${n}}}.xhtml${exact ? `#${escAttr(encodeURIComponent(fragment))}` : ""}"`;
        },
      );
    const head =
      `<meta charset="utf-8"/><title>${escText(c.title)}</title>` +
      [...c.sheets]
        .map((s) => `<link rel="stylesheet" type="text/css" href="${escAttr(s)}"/>`)
        .join("") +
      c.styles.map((s) => `<style>${escText(s)}</style>`).join("");
    const namespaces = new Map([["xmlns:epub", "http://www.idpf.org/2007/ops"], ...c.namespaces]);
    const document = await cleanMarkup(
      `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n` +
        `<html xmlns="http://www.w3.org/1999/xhtml"${[...namespaces].map(([k, v]) => ` ${k}="${escAttr(v)}"`).join("")}` +
        ` lang="${escAttr(language)}" xml:lang="${escAttr(language)}">\n` +
        `<head>${head}</head>\n<body${c.bodyAttrs}>${body}</body>\n</html>\n`,
    );
    return { title: c.title, isBody: c.isBody, document };
  });

  const { title, author } = manifest.metadata;
  const coverPath = coverHref ? `res/${coverHref}` : null;
  return {
    title,
    author,
    language,
    chapters: await Promise.all(documents),
    resources,
    resourceTypes,
    coverPath: coverPath && resources.has(coverPath) ? coverPath : null,
  };
}
