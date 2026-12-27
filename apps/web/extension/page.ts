/// <reference types="chrome" />
// Runs inside a store's page: says what book the page is about when asked, and tags a book Foxing lists. The page is read here and
// checked against Foxing's list by the worker, on this computer; nothing about the page is sent to Foxing.
import tokens from "capsomer/tokens.css?inline";
import family from "capsomer/family-fox.css?inline";
import site from "capsomer/site-foxing.css?inline";
import button from "capsomer/button.css?inline";
import text from "capsomer/text.css?inline";
import { readNotebook } from "./kindle-notebook";
import { askWorker, type Match, type PageAnswer, type ToPage } from "./messages";
import { readPageBook } from "./page-book";
import { FOXING, TAG_HOSTS } from "./site";
import own from "./tag.css?inline";

declare global {
  interface Window {
    /** Set once this script is in the page: the toolbar button puts it into a page that does not have it yet. */
    foxingPageLoaded?: true;
  }
}

/** A small box in the page's corner, in a shadow root: the page's styles and Foxing's never meet. */
function box(): { host: HTMLElement; card: HTMLElement } {
  const host = document.createElement("foxing-tag");
  const root = host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  // The family's colors sit in a layer, as on the site, so Foxing's own win over them.
  // Capsomer hangs its scales on the page's root, which a shadow root has none of: here they hang on the box itself.
  sheet.replaceSync(
    [tokens, `@layer cap.tokens {${family}}`, site, button, text, own]
      .join("\n")
      .replaceAll(":root", ":host"),
  );
  root.adoptedStyleSheets = [sheet];

  // Capsomer's tokens hang on these attributes, the site's on an element around the family's.
  const frame = root.appendChild(document.createElement("div"));
  frame.dataset.capSite = "foxing";
  frame.dataset.theme = "light";
  const card = frame.appendChild(document.createElement("div"));
  card.dataset.family = "fox";
  card.dataset.density = "comfortable";
  card.className = "tag";
  document.documentElement.appendChild(host);
  return { host, card };
}

function link(card: HTMLElement, href: string, label: string) {
  const a = card.appendChild(document.createElement("a"));
  a.className = "cap-btn";
  a.dataset.variant = "primary";
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = label;
}

function words(card: HTMLElement, said: string, role?: string) {
  const span = card.appendChild(document.createElement("span"));
  span.className = "cap-text";
  span.dataset.size = "small";
  span.dataset.face = "ui";
  if (role) span.setAttribute("role", role);
  span.textContent = said;
}

function closer(host: HTMLElement, card: HTMLElement, label: string) {
  const close = card.appendChild(document.createElement("button"));
  close.type = "button";
  close.className = "cap-btn";
  close.dataset.variant = "quiet";
  close.setAttribute("aria-label", label);
  close.textContent = "✕";
  close.addEventListener("click", () => host.remove());
}

function tag(match: NonNullable<Match>) {
  const { host, card } = box();
  link(
    card,
    `${FOXING}/books/${match.slug}`,
    match.free ? "Free to read on Foxing" : "See it on Foxing",
  );
  if (match.marks.length > 0) words(card, match.marks.slice(0, 2).join(" · "));
  closer(host, card, "Hide the Foxing tag");
}

/** How long a message stays on the page. */
const SAID_FOR = 8000;

/** The message showing, if one is. */
let saying: HTMLElement | undefined;

function say({ text: said, link: to }: Extract<ToPage, { type: "say" }>) {
  saying?.remove();
  const { host, card } = box();
  saying = host;
  words(card, said, "status");
  if (to) link(card, to.href, to.label);
  closer(host, card, "Close");
  setTimeout(() => host.remove(), SAID_FOR);
}

if (!window.foxingPageLoaded) {
  window.foxingPageLoaded = true;
  chrome.runtime.onMessage.addListener((message: ToPage, _sender, answer) => {
    if (message.type === "say") {
      say(message);
      answer();
    } else
      answer({
        book: readPageBook(document),
        selected: getSelection()?.toString().trim() ?? "",
        notebook: readNotebook(document),
      } satisfies PageAnswer);
    return false;
  });
  // The toolbar button puts this script into any page to read it; only the stores the reader turned tags on for get a tag.
  const book = TAG_HOSTS.includes(location.hostname) ? readPageBook(document) : null;
  if (book)
    void (async () => {
      const match = await askWorker<Match>({ type: "match", book });
      if (match) tag(match);
    })();
}
