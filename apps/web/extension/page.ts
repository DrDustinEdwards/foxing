/// <reference types="chrome" />
// Runs inside a store's page: says what book the page is about when asked, and tags a book Foxing lists. The page is read here and
// checked against Foxing's list by the worker, on this computer; nothing about the page is sent to Foxing.
import tokens from "capsomer/tokens.css?inline";
import family from "capsomer/family-fox.css?inline";
import site from "capsomer/site-foxing.css?inline";
import button from "capsomer/button.css?inline";
import text from "capsomer/text.css?inline";
import { askWorker, type Match, type ToPage } from "./messages";
import { readPageBook } from "./page-book";
import { FOXING, TAG_HOSTS } from "./site";
import own from "./tag.css?inline";

declare global {
  interface Window {
    /** Set once this script is in the page: the toolbar button puts it into a page that does not have it yet. */
    foxingPage?: true;
  }
}

function tag(match: NonNullable<Match>) {
  const host = document.createElement("foxing-tag");
  const root = host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  // Capsomer hangs its scales on the page's root, which a shadow root has none of: here they hang on the tag itself.
  sheet.replaceSync(
    [tokens, family, site, button, text, own].join("\n").replaceAll(":root", ":host"),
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

  const link = card.appendChild(document.createElement("a"));
  link.className = "cap-btn";
  link.dataset.variant = "primary";
  link.href = `${FOXING}/books/${match.slug}`;
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = match.free ? "Free to read on Foxing" : "See it on Foxing";

  if (match.marks.length > 0) {
    const marks = card.appendChild(document.createElement("span"));
    marks.className = "cap-text";
    marks.dataset.size = "small";
    marks.dataset.face = "ui";
    marks.textContent = match.marks.slice(0, 2).join(" · ");
  }

  const close = card.appendChild(document.createElement("button"));
  close.type = "button";
  close.className = "cap-btn";
  close.dataset.variant = "quiet";
  close.setAttribute("aria-label", "Hide the Foxing tag");
  close.textContent = "✕";
  close.addEventListener("click", () => host.remove());

  document.documentElement.appendChild(host);
}

if (!window.foxingPage) {
  window.foxingPage = true;
  chrome.runtime.onMessage.addListener((message: ToPage, _sender, answer) => {
    if (message.type === "read") answer(readPageBook(document));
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
