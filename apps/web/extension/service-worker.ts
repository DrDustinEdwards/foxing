/// <reference types="chrome" />
// The extension's worker. It keeps Foxing's list of books to tag and says which of them a store's page is about, puts the page
// script into the stores the reader turned tags on for, and carries the extension's requests to foxing.app: a request from here
// goes with the reader's own sign-in there, so the extension never sees or keeps a password.
import { matchBook } from "@foxing/core/book-match";
import type { ExtensionBook } from "@foxing/types";
import { type ApiAnswer, askPage, type PageAnswer, type ToWorker } from "./messages";
import { bookSource, keepQuotes } from "./quotes";
import { FOXING, TAG_SITES } from "./site";

const DAY = 86_400_000;
const PAGE_SCRIPT = "page";

interface Kept {
  at: number;
  books: ExtensionBook[];
}

/** Foxing's list, fetched again once a day old. A failed fetch leaves the list it has. */
async function listed(): Promise<ExtensionBook[]> {
  const { list } = (await chrome.storage.local.get("list")) as { list?: Kept };
  if (list && Date.now() - list.at < DAY) return list.books;
  try {
    const answer = await fetch(`${FOXING}/api/v1/extension/books`, { credentials: "omit" });
    if (!answer.ok) throw new Error(`the list answered ${answer.status}`);
    const { books } = (await answer.json()) as { books: ExtensionBook[] };
    await chrome.storage.local.set({ list: { at: Date.now(), books } satisfies Kept });
    return books;
  } catch (error) {
    console.warn("[foxing] the list of books was not fetched", error);
    return list?.books ?? [];
  }
}

/** One request to Foxing's API as the reader signed in to foxing.app in this browser. */
async function api({ method, path, body }: Extract<ToWorker, { type: "api" }>): Promise<ApiAnswer> {
  try {
    const answer = await fetch(`${FOXING}${path}`, {
      method,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body,
    });
    return { status: answer.status, body: await answer.text() };
  } catch {
    return { status: 0, body: "" };
  }
}

/** Everything the toolbar window asks of Foxing. Nothing else is carried there with the reader's sign-in. */
const ASKED = [
  /^GET \/api\/v1\/(me|today|clubs\/mine|clubs\/closed|clubs\/[\w-]+\/shelf)$/,
  /^POST \/api\/v1\/(library\/import|sync|reads\/[\w-]+\/polls)$/,
];

chrome.runtime.onMessage.addListener((message: ToWorker, sender, answer) => {
  if (message.type === "match") {
    void (async () => answer(matchBook(message.book, await listed())))();
    return true;
  }
  // Only the toolbar window speaks for the reader, never a script in a store's page, and only for what that window does.
  if (
    message.type === "api" &&
    ASKED.some((asked) => asked.test(`${message.method} ${message.path}`)) &&
    sender.url?.startsWith(chrome.runtime.getURL("popup.html"))
  ) {
    void (async () => answer(await api(message)))();
    return true;
  }
  return false;
});

/** The page script is in exactly the stores the reader has allowed. */
async function placePageScript() {
  const allowed = await chrome.permissions.contains({ origins: TAG_SITES });
  const [placed] = await chrome.scripting.getRegisteredContentScripts({ ids: [PAGE_SCRIPT] });
  if (allowed && !placed)
    await chrome.scripting.registerContentScripts([
      { id: PAGE_SCRIPT, js: ["page.js"], matches: TAG_SITES, runAt: "document_idle" },
    ]);
  if (!allowed && placed) await chrome.scripting.unregisterContentScripts({ ids: [PAGE_SCRIPT] });
}

const QUOTE_MENU = "quote";

/** Keeps the words selected on a page in the reader's commonplace book, and says on the page what became of them. */
async function keepSelected(info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) {
  if (tab?.id === undefined) return;
  const page = await askPage<PageAnswer>(tab.id, { type: "read" });
  // The menu's own copy of the words is cut short on a long passage; the page's is whole.
  const quote = page?.selected || info.selectionText?.trim();
  if (!quote) return;
  const source = page?.book ? bookSource(page.book) : (tab.title ?? "");
  let said: Extract<Parameters<typeof askPage>[1], { type: "say" }>;
  try {
    const kept = await keepQuotes(
      async (path, body) => {
        const answer = await api({
          type: "api",
          method: "POST",
          path: `/api/v1${path}`,
          body: JSON.stringify(body),
        });
        if (answer.status !== 200) throw new Error(String(answer.status));
        return JSON.parse(answer.body);
      },
      [{ id: crypto.randomUUID(), quote, source }],
    );
    said = kept.saved
      ? {
          type: "say",
          text: "Saved to your commonplace book.",
          link: { href: `${FOXING}/commonplace`, label: "See it on Foxing" },
        }
      : {
          type: "say",
          text: "Finish setting up your Foxing account to save quotes.",
          link: { href: `${FOXING}/onboarding`, label: "Set it up" },
        };
  } catch (error) {
    said =
      (error as Error).message === "401"
        ? {
            type: "say",
            text: "Sign in to Foxing to save quotes.",
            link: { href: `${FOXING}/login`, label: "Sign in" },
          }
        : { type: "say", text: "Foxing could not save the quote. Try again in a moment." };
  }
  await askPage(tab.id, said);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === QUOTE_MENU) void keepSelected(info, tab);
});

chrome.permissions.onAdded.addListener(() => void placePageScript());
chrome.permissions.onRemoved.addListener(() => void placePageScript());

chrome.runtime.onInstalled.addListener(({ reason }) => {
  void placePageScript();
  // An update finds the menu's line already there.
  void (async () => {
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({
      id: QUOTE_MENU,
      title: "Save quote to Foxing",
      contexts: ["selection"],
    });
  })();
  // The first thing a new reader sees is their shelf, where a book is added and tags are turned on.
  if (reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("reader.html") });
});
