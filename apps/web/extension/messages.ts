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

/** To a store's page: what book are you about? Answered with a PageBook, or null. */
export type ToPage = { type: "read" };

export const askWorker = <T>(message: ToWorker): Promise<T> => chrome.runtime.sendMessage(message);

export type Match = ExtensionBook | null;
