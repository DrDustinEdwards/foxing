import { isOpen } from "@foxing/client/not-open";

/** First in the loader of a page that is not open yet (NOT_OPEN): it answers 404, as an address with no page does. */
export function requireOpen(page: string) {
  if (!isOpen(page)) throw new Response("Not found", { status: 404 });
}
