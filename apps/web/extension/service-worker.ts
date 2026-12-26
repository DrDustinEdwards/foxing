/// <reference types="chrome" />
// The extension's worker. It keeps Foxing's list of books to tag and says which of them a store's page is about, puts the page
// script into the stores the reader turned tags on for, and carries the extension's requests to foxing.app: a request from here
// goes with the reader's own sign-in there, so the extension never sees or keeps a password.
import { matchBook } from "@foxing/core/book-match";
import type { ExtensionBook } from "@foxing/types";
import type { ApiAnswer, ToWorker } from "./messages";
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

chrome.runtime.onMessage.addListener((message: ToWorker, sender, answer) => {
  if (message.type === "match") {
    void (async () => answer(matchBook(message.book, await listed())))();
    return true;
  }
  // Only the extension's own pages speak for the reader, never a script in a store's page.
  if (message.type === "api" && sender.url?.startsWith(chrome.runtime.getURL(""))) {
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

chrome.permissions.onAdded.addListener(() => void placePageScript());
chrome.permissions.onRemoved.addListener(() => void placePageScript());

chrome.runtime.onInstalled.addListener(({ reason }) => {
  void placePageScript();
  // The first thing a new reader sees is their shelf, where a book is added and tags are turned on.
  if (reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("reader.html") });
});
