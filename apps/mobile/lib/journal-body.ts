// A Journal post's HTML (Prelum's render, inside its allowlist) as the blocks the phone draws.
import type { Href } from "expo-router";
import { type ChildNode, type Element, isTag, isText } from "domhandler";
import { parseDocument } from "htmlparser2";
import { API_URL, webPage, webUrlOrNull } from "./web-url";

export interface Span {
  text: string;
  bold?: true;
  italic?: true;
  code?: true;
  strike?: true;
  small?: true;
  href?: string;
}

export type Block =
  | { kind: "heading"; level: number; text: string }
  /** `mark` is the bullet or number of a list item's first paragraph; `indent` how many lists it is in. */
  | { kind: "text"; spans: Span[]; quote: boolean; indent: number; mark?: string }
  | { kind: "image"; src: string; alt: string; width: number | null; height: number | null }
  | { kind: "code"; text: string }
  | { kind: "table"; rows: { head: boolean; cells: Span[][] }[] }
  | { kind: "break" }
  /** A chart, a recording or a film: the website shows it. */
  | { kind: "web" };

type Style = Omit<Span, "text">;
type Place = { quote: boolean; indent: number };

const INLINE: Record<string, Style> = {
  strong: { bold: true },
  b: { bold: true },
  dt: { bold: true },
  em: { italic: true },
  i: { italic: true },
  code: { code: true },
  kbd: { code: true },
  del: { strike: true },
  sup: { small: true },
  sub: { small: true },
};
const FLOWS = new Set(["a", "abbr", "mark", "span", "label", "picture", "cite", "small"]);
const WEB_ONLY = new Set(["svg", "video", "audio", "math", "iframe"]);
const SKIPPED = new Set(["button", "script", "style", "source", "track"]);

/** Every run of spaces as one, none at either end. */
function tidy(spans: Span[]): Span[] {
  const out: Span[] = [];
  let spaced = true;
  for (const span of spans) {
    let text = span.text.replace(/[ \t\r\f]+/g, " ").replace(/ ?\n ?/g, "\n");
    if (spaced) text = text.replace(/^ /, "");
    if (!text) continue;
    spaced = /[ \n]$/.test(text);
    out.push({ ...span, text });
  }
  for (let last = out.at(-1); last; last = out.at(-1)) {
    last.text = last.text.trimEnd();
    if (last.text) break;
    out.pop();
  }
  return out;
}

const plain = (nodes: ChildNode[]): string =>
  nodes.map((n) => (isText(n) ? n.data : isTag(n) && !hidden(n) ? plain(n.children) : "")).join("");

/** What the page keeps from a screen reader, and the "#" beside a heading. */
const hidden = (el: Element) =>
  el.attribs["aria-hidden"] === "true" ||
  /\bheading-anchor\b/.test(el.attribs.class ?? "") ||
  SKIPPED.has(el.name);

const elements = (el: Element, names: string[]): Element[] =>
  el.children
    .filter(isTag)
    .flatMap((child) => (names.includes(child.name) ? [child] : elements(child, names)));

const size = (value: string | undefined) => Number.parseInt(value ?? "", 10) || null;

export function postBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  let run: Span[] = [];
  let mark: string | undefined;

  const flush = (place: Place) => {
    const spans = tidy(run);
    run = [];
    if (spans.length === 0) return;
    blocks.push({ kind: "text", spans, ...place, ...(mark ? { mark } : {}) });
    mark = undefined;
  };

  const list = (el: Element, place: Place) => {
    let number = size(el.attribs.start) ?? 1;
    for (const item of el.children.filter(isTag)) {
      mark = el.name === "ol" ? `${number++}.` : "•";
      const inside = { ...place, indent: place.indent + 1 };
      walk(item.children, {}, inside);
      flush(inside);
      mark = undefined;
    }
  };

  /** The spans of one cell, apart from the text around the table. */
  const cell = (el: Element): Span[] => {
    walk(el.children, {}, { quote: false, indent: 0 });
    const spans = tidy(run);
    run = [];
    return spans;
  };

  const block = (el: Element, style: Style, place: Place) => {
    const heading = /^h([1-6])$/.exec(el.name);
    if (heading) {
      const text = plain(el.children).replace(/\s+/g, " ").trim();
      if (text) blocks.push({ kind: "heading", level: Number(heading[1]), text });
    } else if (el.name === "ul" || el.name === "ol") {
      list(el, place);
    } else if (el.name === "pre") {
      blocks.push({ kind: "code", text: plain(el.children).replace(/\n$/, "") });
    } else if (el.name === "hr") {
      blocks.push({ kind: "break" });
    } else if (el.name === "table") {
      for (const caption of elements(el, ["caption"])) block(caption, style, place);
      const rows = elements(el, ["tr"]).map((row) => {
        const cells = elements(row, ["th", "td"]);
        return { head: cells.every((c) => c.name === "th"), cells: cells.map(cell) };
      });
      if (rows.length > 0) blocks.push({ kind: "table", rows });
    } else {
      const inside = el.name === "blockquote" ? { ...place, quote: true } : place;
      walk(el.children, { ...style, ...INLINE[el.name] }, inside);
      flush(inside);
    }
  };

  const walk = (nodes: ChildNode[], style: Style, place: Place) => {
    for (const node of nodes) {
      if (isText(node)) {
        run.push({ ...style, text: node.data.replace(/\n/g, " ") });
        continue;
      }
      if (!isTag(node) || hidden(node)) continue;
      const { name, attribs } = node;
      if (name === "br") {
        run.push({ ...style, text: "\n" });
      } else if (name === "input") {
        run.push({ ...style, text: "checked" in attribs ? "☑ " : "☐ " });
      } else if (name === "img") {
        flush(place);
        if (attribs.src)
          blocks.push({
            kind: "image",
            src: attribs.src,
            alt: attribs.alt ?? "",
            width: size(attribs.width),
            height: size(attribs.height),
          });
      } else if (WEB_ONLY.has(name)) {
        flush(place);
        if (blocks.at(-1)?.kind !== "web") blocks.push({ kind: "web" });
      } else if (name !== "dt" && (name in INLINE || FLOWS.has(name))) {
        const href = name === "a" ? attribs.href : undefined;
        walk(node.children, { ...style, ...INLINE[name], ...(href ? { href } : {}) }, place);
      } else {
        flush(place);
        block(node, style, place);
      }
    }
  };

  const top = { quote: false, indent: 0 };
  walk(parseDocument(html).children, {}, top);
  flush(top);
  return blocks;
}

/** A picture's address as the phone asks for it: the site's own path, or an address that leaves the scheme to the page it is on. */
export const pictureUrl = (src: string) =>
  src.startsWith("//") ? `https:${src}` : src.startsWith("/") ? `${API_URL}${src}` : src;

/** The site's pages that have a screen here, and that screen's address. */
const SCREENS: [RegExp, string][] = [
  [/^\/books\/([^/]+)$/, "/book/$1"],
  [/^\/authors\/([^/]+)$/, "/author/$1"],
  [/^\/read\/([^/]+)$/, "/reader/$1"],
  [/^(\/journal(?:\/(?!archive$|rss\.xml$)[^/]+)?)$/, "$1"],
  [/^(\/(?:awards|picks)(?:\/[^/]+)?)$/, "$1"],
];

/** Where a link in a post goes: a screen of the app, a web page, or nowhere (a place in the post, another scheme). */
export function postLink(href: string): { screen: Href } | { url: string } | null {
  const path = href.replace(/^https:\/\/(?:www\.)?foxing\.app(?=\/|$)/, "") || "/";
  if (!/^\/(?!\/)/.test(path)) {
    const url = webUrlOrNull(path);
    return url ? { url } : null;
  }
  const page = path.replace(/[?#].*$/, "").replace(/(?<=.)\/$/, "");
  for (const [pattern, screen] of SCREENS)
    if (pattern.test(page)) return { screen: page.replace(pattern, screen) as Href };
  return { url: webPage(path.slice(1)) };
}
