// What the extension's parts say to each other. A store's page can only be read by a script inside it, and only the worker's
// requests to foxing.app carry the reader's sign-in, so the page script and the pages ask the worker.
import type { ExtensionBook } from "@foxing/types";

/** The book a page is about, as the page gives it. */
export interface PageBook {
  title: string;
  author: string;
  isbn13: string | null;
}

export type ToWorker =
  /** Which of Foxing's listed books is this? Answered with it, or null. */
  | { type: "match"; book: PageBook }
  /** A request to Foxing's API as the signed-in reader. Answered with `ApiAnswer`. Taken from the extension's own pages only. */
  | { type: "api"; method: string; path: string; body?: string };

export interface ApiAnswer {
  status: number;
  body: string;
}

/** One of the reader's Kindle highlights, as Amazon's notebook page shows it. */
export interface Highlight {
  quote: string;
  note: string;
  location: string;
}

/** The book open in Amazon's Kindle notebook, and the highlights on the page so far. */
export interface Notebook {
  asin: string;
  title: string;
  author: string;
  highlights: Highlight[];
  /** Amazon has more of this book's highlights than it has put on the page. */
  more: boolean;
}

/** What a page says of itself. */
export interface PageAnswer {
  book: PageBook | null;
  /** The words selected on it. */
  selected: string;
  notebook: Notebook | null;
}

export type ToPage =
  /** What are you about? Answered with a PageAnswer. */
  | { type: "read" }
  /** Tell the reader this, in a small box on the page. */
  | { type: "say"; text: string; link?: { href: string; label: string } };

/**
 * Asks a page, putting the page script there first where it is not yet. Null where Chrome lets no script in: its own pages, its
 * store, and a page the reader has not pressed the extension's button or menu on.
 */
export async function askPage<T = undefined>(tabId: number, message: ToPage): Promise<T | null> {
  const ask = () => chrome.tabs.sendMessage<ToPage, T>(tabId, message);
  try {
    return await ask();
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["page.js"] });
      return await ask();
    } catch {
      return null;
    }
  }
}

export const askWorker = <T>(message: ToWorker): Promise<T> => chrome.runtime.sendMessage(message);

export type Match = ExtensionBook | null;
