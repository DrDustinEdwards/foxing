// Hands Foxing's reader the files of a book kept on this computer. The reader draws each chapter in a frame of its own that cannot
// reach the private file store, so a chapter is given with every file it draws on (styles, pictures, fonts) already named by an
// address the frame can load: one made here, for this page alone, that lasts until the book is closed.
import { bookFile } from "./books";

interface Link {
  href: string;
  type?: string;
}

const HTML = new Set(["application/xhtml+xml", "text/html"]);
const CSS = "text/css";
/** What a chapter draws from another file, and the attribute that names the file. Links to other chapters are left for the reader. */
const DRAWS: [selector: string, attribute: string][] = [
  ["img[src], source[src], audio[src], video[src], embed[src], input[src]", "src"],
  ["link[href]:not([rel~=alternate])", "href"],
  ["image[href], use[href]", "href"],
  ["video[poster]", "poster"],
  ["object[data]", "data"],
];
const XLINK = "http://www.w3.org/1999/xlink";
const CSS_URL = /url\(\s*(["']?)([^"')]+)\1\s*\)|(@import\s+)(["'])([^"']+)\4/g;

/** A path named from inside one of the book's files, as a path from the book's folder; null for what is not a file of the book. */
function resolve(from: string, named: string): string | null {
  if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(named.trim())) return null;
  try {
    const at = new URL(named.trim(), `book:///${from}`);
    return decodeURIComponent(at.pathname.slice(1));
  } catch {
    return null;
  }
}

/** A book's files for the reader, as `fetch`; `close` gives back the memory when the book is closed. */
export function openBookFiles(
  id: string,
  root: string,
): { fetch: typeof fetch; close: () => void } {
  const made = new Map<string, Promise<string | null>>();
  let types: Promise<Map<string, string>> | undefined;

  const typeOf = async (path: string) => {
    types ??= (async () => {
      const manifest = await bookFile(id, "manifest.json");
      const { readingOrder, resources } = JSON.parse((await manifest?.text()) ?? "{}") as {
        readingOrder?: Link[];
        resources?: Link[];
      };
      return new Map(
        [...(readingOrder ?? []), ...(resources ?? [])].map((l) => [l.href, l.type ?? ""]),
      );
    })();
    return (await types).get(path) || "application/octet-stream";
  };

  /** The address a frame can load one of the book's files by; null when the book has no such file. */
  const address = (path: string): Promise<string | null> => {
    let url = made.get(path);
    if (!url) {
      url = (async () => {
        const file = await bookFile(id, path);
        if (!file) return null;
        const type = await typeOf(path);
        const body = type === CSS ? await styles(path, await file.text()) : file;
        return URL.createObjectURL(new Blob([body], { type }));
      })();
      made.set(path, url);
    }
    return url;
  };

  /** A stylesheet with the files it names (fonts, pictures, other sheets) by their addresses. */
  async function styles(from: string, css: string): Promise<string> {
    const named = new Map<string, string>();
    for (const [, , inUrl, , , imported] of css.matchAll(CSS_URL)) {
      const name = inUrl ?? imported;
      const path = resolve(from, name);
      // A sheet that imports itself, straight or by a ring, would wait on itself.
      const url = path && path !== from && !pending.has(path) ? await within(path) : null;
      if (url) named.set(name, url);
    }
    return css.replace(
      CSS_URL,
      (whole, _q, inUrl?: string, at?: string, _q2?: string, imported?: string) => {
        const url = named.get(inUrl ?? imported ?? "");
        if (!url) return whole;
        return at ? `${at}"${url}"` : `url("${url}")`;
      },
    );
  }
  const pending = new Set<string>();
  async function within(path: string) {
    pending.add(path);
    try {
      return await address(path);
    } finally {
      pending.delete(path);
    }
  }

  async function chapter(path: string, type: string, text: string): Promise<string> {
    const doc = new DOMParser().parseFromString(text, type as DOMParserSupportedType);
    // A chapter that does not parse is handed on as it is, and the reader says so.
    if (doc.querySelector("parsererror")) return text;
    const point = async (el: Element, attribute: string, xlink = false) => {
      const named = xlink ? el.getAttributeNS(XLINK, "href") : el.getAttribute(attribute);
      const target = named ? resolve(path, named) : null;
      const url = target ? await address(target) : null;
      if (!url) return;
      if (xlink) el.setAttributeNS(XLINK, "xlink:href", url);
      else el.setAttribute(attribute, url);
    };
    for (const [selector, attribute] of DRAWS)
      for (const el of doc.querySelectorAll(selector)) await point(el, attribute);
    for (const el of doc.querySelectorAll("image, use"))
      if (el.hasAttributeNS(XLINK, "href")) await point(el, "href", true);
    for (const el of doc.querySelectorAll("img[srcset], source[srcset]"))
      el.removeAttribute("srcset");
    for (const el of doc.querySelectorAll("style"))
      el.textContent = await styles(path, el.textContent ?? "");
    for (const el of doc.querySelectorAll("[style*='url(']"))
      el.setAttribute("style", await styles(path, el.getAttribute("style") ?? ""));
    return type === "text/html"
      ? `<!DOCTYPE html>${doc.documentElement.outerHTML}`
      : new XMLSerializer().serializeToString(doc);
  }

  return {
    fetch: async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      const path = url.startsWith(root)
        ? decodeURIComponent(url.slice(root.length).split(/[?#]/)[0])
        : null;
      const file = path ? await bookFile(id, path) : null;
      if (!path || !file) return new Response("Not found", { status: 404 });
      const type = path.endsWith(".json") ? "application/json" : await typeOf(path);
      const body = HTML.has(type) ? await chapter(path, type, await file.text()) : file;
      return new Response(body, { headers: { "Content-Type": type } });
    },
    close: () => {
      for (const url of made.values()) void url.then((u) => u && URL.revokeObjectURL(u));
      made.clear();
    },
  };
}
