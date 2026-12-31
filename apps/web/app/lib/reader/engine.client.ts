// Client-only Readium ts-toolkit wiring, imported dynamically from an effect so none of it evaluates during SSR.
import { HttpFetcher, Locator as ReadiumLocator, Manifest, Publication } from "@readium/shared";
import {
  type Decoration,
  EpubNavigator,
  type EpubNavigatorListeners,
  EpubPreferences,
  type IInjectableRule,
} from "@readium/navigator";
import type { HighlightColor } from "@foxing/core";
import { chapterTitleCss } from "@foxing/core/chapter-title-style";
import serifCoreItalic from "capsomer/fonts/source-serif-4-latin-core-italic.woff2?url";
import serifCoreNormal from "capsomer/fonts/source-serif-4-latin-core-normal.woff2?url";
import serifRestItalic from "capsomer/fonts/source-serif-4-latin-rest-italic.woff2?url";
import serifRestNormal from "capsomer/fonts/source-serif-4-latin-rest-normal.woff2?url";
import { allowDocumentParsing } from "@dustinedwards/site-runtime/trusted-types";
import { bookFaceRule, drawingRule } from "./book-font";
import {
  nonceReadiumInjectables,
  dropReadiumScripts,
  pageNonce,
  readerFramePolicy,
} from "./frame-policy.client";
import {
  decorationStyleFor,
  noteOutlineStyleFor,
  otherDecorationStyleFor,
  popularDecorationStyleFor,
} from "./locator";
import type { Locator, SelectionContext } from "./locator";
import type { ReaderSettings, ReaderTheme } from "./settings";
import { initialEpubPreferences, READING_CANVAS, toEpubPreferences } from "./settings";

const CONTEXT_CHARS = 40;
const ANNOTATION_GROUP = "annotations";
// A second group, drawn but never registered for activation, carrying the "has a note" outline, so the ANNOTATION_GROUP
// fill is the sole click target and a tap resolves to one annotation.
const NOTE_GROUP = "annotation-notes";
// The popular-highlights ambient underline: its own non-active group so it never competes for a click.
const POPULAR_GROUP = "popular-highlights";

export interface DecorationRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface HighlightSpec {
  id: string;
  locator: Locator;
  color: HighlightColor;
  hasNote: boolean;
  ownership: "mine" | "other";
}

interface PopularSpec {
  id: string;
  locator: Locator;
}

interface SelectionPayload {
  text: string;
  locator: Locator;
  context: SelectionContext;
  rect: { x: number; y: number; width: number; height: number } | null;
}

interface EngineListeners {
  /** `end` is how far through the file the page in view ends, from 0 to 1. */
  onPosition: (locator: Locator, end: number) => void;
  onSelection: (payload: SelectionPayload) => void;
  /** `rect` is the tapped passage in this window's pixels. */
  onDecorationActivated: (id: string, rect: DecorationRect | null) => void;
  /** Whether the last lines of the chapter being read are on the screen. */
  onChapterEnd: (at: boolean) => void;
}

export interface CreateEngineOptions {
  container: HTMLElement;
  manifestUrl: string;
  /** A release: each chapter's title, from the contents, is drawn above its text. */
  drawTitles?: boolean;
  /**
   * A book kept on the reader's computer (the Chrome extension): reads its files, in place of the network. Its page's policy takes no
   * nonce and asks for no Trusted Types.
   */
  files?: typeof fetch;
  initialLocator: Locator | null;
  settings: ReaderSettings;
  listeners: EngineListeners;
}

export interface TocEntry {
  href: string;
  title: string;
}

export interface ReaderEngine {
  toc: TocEntry[];
  next: () => void;
  prev: () => void;
  goToHref: (href: string) => void;
  goToLocator: (locator: Locator) => void;
  goToTotalProgression: (fraction: number) => void;
  applyHighlights: (specs: HighlightSpec[], theme: ReaderTheme) => void;
  applyPopular: (specs: PopularSpec[], theme: ReaderTheme) => void;
  applySettings: (settings: ReaderSettings) => Promise<void>;
  currentLocator: () => Locator | null;
  destroy: () => Promise<void>;
}

/** One mark for Readium to draw; none for a stored place it cannot read. */
function decoration(
  mark: { id: string; locator: Locator },
  style: Decoration["style"],
): Decoration[] {
  const locator = ReadiumLocator.deserialize(mark.locator);
  return locator ? [{ id: mark.id, locator, style }] : [];
}

/** A frame's rect is in device pixels from its own corner. The engine pools frames, so the shown one is picked, not the first. */
function inWindow(container: HTMLElement, rect: DecorationRect): DecorationRect | null {
  const frames = Array.from(container.querySelectorAll("iframe"));
  const shown =
    frames.find((f) => f.style.visibility !== "hidden" && f.style.opacity !== "0") ?? frames[0];
  if (!shown) return null;
  const corner = shown.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  return {
    top: corner.top + rect.top / dpr,
    left: corner.left + rect.left / dpr,
    width: rect.width / dpr,
    height: rect.height / dpr,
  };
}

function serialize(loc: unknown): Locator {
  const anyLoc = loc as { serialize?: () => Locator };
  return anyLoc?.serialize ? anyLoc.serialize() : (loc as Locator);
}

// Content frames are same-origin blob iframes, so the parent can read their live selection.
function readSelectionContext(
  container: HTMLElement,
): (SelectionContext & { exact: string }) | null {
  const iframes = Array.from(container.querySelectorAll("iframe"));
  for (const iframe of iframes) {
    const win = iframe.contentWindow as
      | (Window & { _readium_cssSelectorGenerator?: unknown })
      | null;
    const sel = win?.getSelection?.();
    if (!win || !sel || sel.rangeCount === 0 || sel.isCollapsed) continue;
    const exact = sel.toString();
    if (!exact.trim()) continue;

    const range = sel.getRangeAt(0);
    const doc = win.document;
    const blockTags = new Set([
      "P",
      "DIV",
      "LI",
      "BLOCKQUOTE",
      "SECTION",
      "TD",
      "H1",
      "H2",
      "H3",
      "H4",
    ]);
    let rootEl: Element | null =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? (range.commonAncestorContainer as Element)
        : range.commonAncestorContainer.parentElement;
    while (rootEl && !blockTags.has(rootEl.tagName) && rootEl.parentElement) {
      rootEl = rootEl.parentElement;
    }
    const root = rootEl ?? doc.body;
    const rootText = root.textContent ?? "";

    const startProbe = doc.createRange();
    startProbe.selectNodeContents(root);
    startProbe.setEnd(range.startContainer, range.startOffset);
    const startOffset = startProbe.toString().length;
    const endOffset = startOffset + exact.length;

    const before = rootText.slice(Math.max(0, startOffset - CONTEXT_CHARS), startOffset);
    const after = rootText.slice(endOffset, endOffset + CONTEXT_CHARS);

    let cssSelector: string | undefined;
    const gen = win._readium_cssSelectorGenerator as
      | { getCssSelector?: (el: Element, opts: unknown) => string }
      | undefined;
    if (gen?.getCssSelector) {
      try {
        cssSelector = gen.getCssSelector(root, {
          selectors: ["id", "class", "tag", "nthchild", "nthoftype"],
        });
      } catch {
        cssSelector = undefined;
      }
    }
    return { exact, before, after, cssSelector };
  }
  return null;
}

/**
 * Opens the reader. Readium parses each chapter into an inert document and loads it into a blob: frame; the page's Trusted
 * Types default policy escapes markup at that sink unless the page holds allowDocumentParsing(), held until destroy().
 */
export async function createEngine(opts: CreateEngineOptions): Promise<ReaderEngine> {
  const releaseParsing = allowDocumentParsing();
  try {
    const engine = await openEngine(opts);
    return {
      ...engine,
      destroy: async () => {
        await engine.destroy();
        releaseParsing();
      },
    };
  } catch (error) {
    releaseParsing();
    throw error;
  }
}

/**
 * A chapter's title above its text, as a style sheet for that one file (the rule is chapterTitleCss, shared with the phone's book
 * file).
 */
function chapterTitleRules(toc: { href: string; title?: string }[]): IInjectableRule[] {
  return toc.flatMap((entry, i) => {
    const css = chapterTitleCss(entry.title ?? "");
    const file = entry.href.split("#")[0]!;
    if (!css || toc.findIndex((e) => e.href.split("#")[0] === file) !== i) return [];
    return [
      {
        resources: [file],
        append: [
          {
            id: `foxing-chapter-title-${i}`,
            as: "link",
            rel: "stylesheet",
            target: "head",
            blob: new Blob([css], { type: "text/css" }),
          },
        ],
      },
    ];
  });
}

async function openEngine(opts: CreateEngineOptions): Promise<ReaderEngine> {
  const { container, manifestUrl, files, initialLocator, settings, listeners } = opts;

  const get = files ?? window.fetch.bind(window);
  const answer = await get(manifestUrl);
  if (!answer.ok) throw new Error(`the book's manifest answered ${answer.status}`);
  const manifest = Manifest.deserialize(await answer.json());
  if (!manifest) throw new Error("invalid manifest");
  manifest.setSelfLink(manifestUrl);

  const fetcher = new HttpFetcher(get, manifest.baseURL);
  const pub = new Publication({ manifest, fetcher });

  let positions = await pub.positionsFromManifest();
  if (positions.length === 0) {
    const items = manifest.readingOrder.items;
    positions = items
      .map((l, i) =>
        ReadiumLocator.deserialize({
          href: l.href,
          type: l.type ?? "application/xhtml+xml",
          locations: {
            position: i + 1,
            totalProgression: items.length > 1 ? i / (items.length - 1) : 0,
            progression: 0,
          },
        }),
      )
      .filter((l): l is ReadiumLocator => l !== undefined);
  }

  const initial = initialLocator
    ? (ReadiumLocator.deserialize(initialLocator) ?? positions[0])
    : positions[0];

  const navListeners: EpubNavigatorListeners = {
    // Readium makes the frames, a new one for a new file, and names none.
    frameLoaded: () => {
      for (const frame of host.querySelectorAll("iframe"))
        frame.title = manifest.metadata.title.getTranslation();
    },
    positionChanged: (loc) =>
      listeners.onPosition(serialize(loc), nav.viewport.progressions.get(loc.href)?.end ?? 0),
    viewportChanged: ({ readingOrder, progressions }) => {
      const last = readingOrder.at(-1);
      listeners.onChapterEnd(!!last && (progressions.get(last)?.end ?? 0) > 0.999);
    },
    timelineItemChanged: () => {},
    tap: () => false,
    // Handled: a mouse turns pages by the edge buttons (PageEdges) and the keys. Left to Readium, a double click that picks a word
    // near an edge would turn the page too.
    click: () => true,
    zoom: () => {},
    miscPointer: () => {},
    scroll: () => {},
    customEvent: () => {},
    handleLocator: () => false,
    textSelected: (sel) => {
      // A double click on blank space selects a space or a line break: no passage.
      if (!sel.text.trim()) return;
      const base = sel.locator ? serialize(sel.locator) : null;
      if (!base) return;
      const ctx = readSelectionContext(container);
      listeners.onSelection({
        text: sel.text,
        locator: base,
        context: ctx ? { before: ctx.before, after: ctx.after, cssSelector: ctx.cssSelector } : {},
        rect: { x: sel.x, y: sel.y, width: sel.width, height: sel.height },
      });
    },
    contentProtection: () => {},
    contextMenu: () => {},
    peripheral: () => {},
  };

  // Readium empties the element it was given when it is destroyed. Two engines can share the container for a moment (React mounts
  // the reader twice in development, and a book change overlaps the old teardown), so each gets an element of its own inside it.
  const host = container.appendChild(document.createElement("div"));
  host.style.cssText = "width:100%;height:100%";
  const here = (file: string) => new URL(file, location.origin).href;
  const bookFace = {
    core: { normal: here(serifCoreNormal), italic: here(serifCoreItalic) },
    rest: { normal: here(serifRestNormal), italic: here(serifRestItalic) },
  };
  const nav = new EpubNavigator(host, pub, navListeners, positions, initial, {
    preferences: initialEpubPreferences(settings),
    defaults: {},
    injectables: {
      rules: [
        ...(files ? [] : [readerFramePolicy(pageNonce())]),
        bookFaceRule(bookFace, manifest.metadata.languages?.[0] ?? ""),
        drawingRule(READING_CANVAS.dark.bg),
        ...(opts.drawTitles ? chapterTitleRules(manifest.toc?.items ?? []) : []),
      ],
      // The policy Readium writes into each page allows the book's own folder and what is listed here: these four files, no more.
      allowedDomains: [...Object.values(bookFace.core), ...Object.values(bookFace.rest)],
    },
  });
  if (files) await dropReadiumScripts(nav);
  else await nonceReadiumInjectables(nav);
  await nav.load().catch((error: unknown) => {
    host.remove();
    throw error;
  });

  nav.registerDecorationObserver(ANNOTATION_GROUP, {
    onDecorationActivated: (event) => {
      listeners.onDecorationActivated(
        event.decoration.id,
        event.rect ? inWindow(container, event.rect) : null,
      );
      return true;
    },
  });

  // Applied once loaded so an out-of-range value can never block the first render.
  try {
    await nav.submitPreferences(new EpubPreferences(toEpubPreferences(settings)));
  } catch (e) {
    console.warn("[reader] initial submitPreferences failed", e);
  }

  // ReadiumCSS computes column geometry once from the iframe's inner width, and a fresh frame can do that before the fill
  // width is painted (leaving 300px); nudging resize recomputes it, and is a no-op once it matches.
  const forceRelayout = (): Promise<void> => {
    const rh = (nav as unknown as { resizeHandler?: () => Promise<void> }).resizeHandler;
    return typeof rh === "function" ? rh.call(nav).catch(() => {}) : Promise.resolve();
  };

  // Once the fill width is painted, recompute geometry then re-navigate to the saved locator (the relayout can shift it a
  // page). Both finish before the engine is handed over: Readium drops any navigation made while another is in flight.
  await new Promise<void>((done) =>
    requestAnimationFrame(() => requestAnimationFrame(() => done())),
  );
  await forceRelayout();
  if (initialLocator) await new Promise<void>((done) => nav.go(initial, false, () => done()));

  const findByProgression = (fraction: number): ReadiumLocator => {
    const clamped = Math.max(0, Math.min(1, fraction));
    let best = positions[0];
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const p of positions) {
      const tp = p.locations?.totalProgression ?? 0;
      const diff = Math.abs(tp - clamped);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = p;
      }
    }
    return best;
  };

  const toc: TocEntry[] = (manifest.toc?.items ?? []).map((l) => ({
    href: l.href,
    title: l.title ?? l.href,
  }));

  return {
    toc,
    next: () => nav.goForward(false, () => {}),
    prev: () => nav.goBackward(false, () => {}),
    goToHref: (href: string) => {
      const file = href.split("#")[0];
      const link = pub.readingOrder.items.find((l) => l.href === file);
      if (!link) return;
      // To a place, not to the file: going to the file the reader is already in would move nothing. An entry with an anchor goes to
      // the anchor, any other to the file's first page. Readium reads a progression of exactly 0 as none given and stays where it
      // is, so the first page is asked for as the smallest step past it.
      const anchor = href.split("#")[1];
      const to = ReadiumLocator.deserialize({
        href: link.href,
        type: link.type ?? "application/xhtml+xml",
        locations: anchor ? { fragments: [anchor] } : { progression: 1e-9 },
      });
      if (to) nav.go(to, false, () => {});
    },
    goToLocator: (locator: Locator) => {
      const loc = ReadiumLocator.deserialize(locator);
      if (loc) nav.go(loc, false, () => {});
    },
    goToTotalProgression: (fraction: number) =>
      nav.go(findByProgression(fraction), false, () => {}),
    applyHighlights: (specs: HighlightSpec[], theme: ReaderTheme) => {
      const marks = specs.flatMap((s) =>
        decoration(
          s,
          s.ownership === "other"
            ? otherDecorationStyleFor(s.color, theme)
            : decorationStyleFor(s.color, theme),
        ),
      );
      nav.applyDecorations(marks, ANNOTATION_GROUP);
      // The note outline is a separate group so it stays purely visual; only your own notes get it.
      const notes = specs
        .filter((s) => s.hasNote && s.ownership === "mine")
        .flatMap((s) => decoration(s, noteOutlineStyleFor(s.color, theme)));
      nav.applyDecorations(notes, NOTE_GROUP);
    },
    applyPopular: (specs: PopularSpec[], theme: ReaderTheme) => {
      const marks = specs.flatMap((s) => decoration(s, popularDecorationStyleFor(theme)));
      nav.applyDecorations(marks, POPULAR_GROUP);
    },
    applySettings: async (next: ReaderSettings) => {
      await nav.submitPreferences(new EpubPreferences(toEpubPreferences(next)));
      // Deferred a frame so the container's new max-width (which tracks the column count) is committed before measuring.
      requestAnimationFrame(() => void forceRelayout());
    },
    currentLocator: () => {
      try {
        return serialize(nav.currentLocator);
      } catch {
        return null;
      }
    },
    destroy: async () => {
      await nav.destroy();
      host.remove();
    },
  };
}
