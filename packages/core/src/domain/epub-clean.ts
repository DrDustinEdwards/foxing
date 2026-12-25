// Cleans one XHTML or SVG file from a book, once, when the book is added. The reader shows a
// book's files in a frame on the app's own origin, so what a file can run must be settled before
// it is stored: the page's Content-Security-Policy is the second layer, not the only one.
//
// Removed: script, iframe, frame, frameset, object, embed, applet, base, form, meta refresh,
// SVG animate and set (they can rewrite an href after the check), comments, processing instructions, and
// a doctype's own declarations (an entity can hold markup nothing here would see; one that names a
// character outside ASCII, a dash or an accented letter, is written out where the book uses it). Every on*
// attribute, srcdoc, action and formaction go too. An address may be relative or a data: image
// (not SVG); a link the reader follows may also be http, https, mailto or tel. No other attribute
// may name another site, which would learn who opened the book. Style sheets are stored as written:
// what a url() or @import in one names is refused by the page's Content-Security-Policy alone.
// The file is rewritten token by token as it is read, never held whole; attribute and text bytes pass through as written.
import { Parser } from "htmlparser2";
import { decodeHTML } from "entities";
import { localName } from "./epub-package";
import { BookFileError, UNREADABLE } from "./zip";

const DROP_ELEMENTS = new Set([
  "script",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "base",
  "form",
  "animate",
  "set",
]);
const DROP_ATTRIBUTES = new Set(["srcdoc", "action", "formaction", "ping"]);
const LINK_SCHEMES = new Set(["http", "https", "mailto", "tel"]);
const SRCSETS = new Set(["srcset", "imagesrcset"]);
const ADDRESSES = new Set(["href", "src", "poster", "data", "background", ...SRCSETS]);
const ENTITY = /<?!ENTITY\s+([\w.-]+)\s+(["'])(.{1,100}?)\2/gi;
const SAFE_DATA = /^data:image\/(?:png|jpe?g|gif|webp|avif);/i;

// The parser holds every open element, one tag's attributes and one unfinished token; a crafted file would make each huge.
const MAX_DEPTH = 5000;
const MAX_ATTRIBUTES = 1000;
const MAX_TOKEN_CHARS = 8 * 1024 * 1024;

function urlAllowed(raw: string, isLink: boolean): boolean {
  // eslint-disable-next-line no-control-regex
  const value = decodeHTML(raw).replace(/[\u0000- \u007f-\u009f�]/g, "");
  if (/^[\\/]{2}/.test(value)) return isLink;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(value);
  if (!scheme) return true;
  const name = scheme[1].toLowerCase();
  return (isLink && LINK_SCHEMES.has(name)) || (name === "data" && SAFE_DATA.test(value));
}

function attributeAllowed(tag: string, name: string, value: string): boolean {
  const local = localName(name);
  if (local.startsWith("on") || DROP_ATTRIBUTES.has(local)) return false;
  if (!ADDRESSES.has(local)) return true;
  if (SRCSETS.has(local)) return value.split(",").every((one) => urlAllowed(one, false));
  return urlAllowed(value, local === "href" && (tag === "a" || tag === "area"));
}

/** `onText` is given the readable text, style sheets left out; a tag between two pieces arrives as a space. */
export async function* cleanBookMarkup(
  source: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
  onText?: (text: string) => void,
): AsyncGenerator<Uint8Array> {
  let out: string[] = [];
  let depth = 0;
  let attributes = 0;
  let unfinished = 0; // characters read since the parser last finished a token
  let inStyle = false;
  let skipDepth = 0;
  let pending: string | null = null; // an open tag not yet written, so <br/> stays self-closing
  let inCdata = false;
  const entities = new Map<string, string>();
  const spelled = (text: string) =>
    entities.size ? text.replace(/&([\w.-]+);/g, (as, name) => entities.get(name) ?? as) : text;
  let inSubset = false; // inside a doctype's own declarations, which end where the first element opens

  const flush = () => {
    if (pending !== null) {
      out.push(pending, ">");
      pending = null;
    }
  };

  const parser = new Parser(
    {
      onattribute() {
        unfinished = 0;
        if (++attributes > MAX_ATTRIBUTES) throw new BookFileError(UNREADABLE);
      },
      onprocessinginstruction(_name, data) {
        unfinished = 0;
        if (inSubset || /^!doctype\s/i.test(data))
          for (const [, name, , value] of data.matchAll(ENTITY)) {
            const text = decodeHTML(value);
            // eslint-disable-next-line no-control-regex
            if (!/[\u0000-\u009f]/.test(text)) entities.set(name, text);
          }
        if (skipDepth || inSubset || !/^(?:\?xml\s|!doctype\s)/i.test(data)) return;
        flush();
        const subset = data.startsWith("!") ? data.indexOf("[") : -1;
        inSubset = subset >= 0;
        if (inSubset) data = data.slice(0, subset).trimEnd();
        // htmlparser2 hands over `?xml version="1.0"?` without its closing "?"; a declaration without it is not
        // XML, and the reader's DOMParser refuses the whole page.
        out.push("<", data.startsWith("?") && !data.endsWith("?") ? `${data}?` : data, ">");
      },
      onopentag(name, attrs) {
        unfinished = 0;
        attributes = 0;
        if (++depth > MAX_DEPTH) throw new BookFileError(UNREADABLE);
        if (skipDepth) {
          skipDepth++;
          return;
        }
        inSubset = false;
        const local = localName(name);
        inStyle = local === "style";
        onText?.(" ");
        const refresh =
          local === "meta" &&
          Object.entries(attrs).some(
            ([key, value]) => localName(key) === "http-equiv" && /refresh/i.test(decodeHTML(value)),
          );
        if (DROP_ELEMENTS.has(local) || refresh) {
          skipDepth = 1;
          return;
        }
        flush();
        let tag = `<${name}`;
        for (const [key, raw] of Object.entries(attrs)) {
          const value = spelled(raw);
          if (attributeAllowed(local, key, value))
            tag += ` ${key}="${value.replaceAll('"', "&quot;")}"`;
        }
        pending = tag;
      },
      onclosetag(name, selfClosed) {
        depth--;
        if (skipDepth) {
          skipDepth--;
          return;
        }
        inStyle = false;
        onText?.(" ");
        if (pending !== null && selfClosed) {
          out.push(pending, "/>");
          pending = null;
        } else {
          flush();
          out.push("</", name, ">");
        }
      },
      // Written out as escaped text: a page served as HTML has no CDATA, and what one holds would run there as markup.
      oncdatastart() {
        inCdata = true;
      },
      oncdataend() {
        inCdata = false;
      },
      ontext(raw) {
        unfinished = 0;
        if (skipDepth || inSubset) return;
        flush();
        const text = inCdata ? raw.replaceAll("&", "&amp;").replaceAll("<", "&lt;") : spelled(raw);
        out.push(text);
        if (!inStyle) onText?.(text);
      },
      // Dropped: this parser and a browser reading the page as HTML end a comment in different places (`<!-->` ends one there),
      // so markup inside one could come alive.
      oncomment() {
        unfinished = 0;
      },
    },
    { xmlMode: true, decodeEntities: false, recognizeSelfClosing: true },
  );
  const encoder = new TextEncoder();
  const written = () => {
    const bytes = encoder.encode(out.join(""));
    out = [];
    return bytes;
  };
  const decoder = new TextDecoder();
  let tail = ""; // an entity's name cut in two by the end of a chunk
  for await (const chunk of source) {
    const text = tail + decoder.decode(chunk, { stream: true });
    tail = /&[\w.-]{0,100}$/.exec(text)?.[0] ?? "";
    unfinished += text.length - tail.length;
    parser.write(text.slice(0, text.length - tail.length));
    if (unfinished > MAX_TOKEN_CHARS) throw new BookFileError(UNREADABLE);
    if (out.length) yield written();
  }
  parser.end(tail + decoder.decode());
  flush();
  if (out.length) yield written();
}
