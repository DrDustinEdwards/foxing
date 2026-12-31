import type { Breadcrumb } from "@sentry/react-native";

type Data = Record<string, unknown>;
type Span = { description?: string; data?: Data };

/** An address without its query (a search, a cursor), an invite's code, and the push token it may end in. */
const bare = (url: string) =>
  url
    .replace(/[?#].*$/, "")
    .replace(/\/join\/[^/]+/, "/join/code")
    .replace(/\/push\/[^/]+$/, "/push/token");

/** A request's details, its address made bare. The native side keeps the query and fragment beside it. */
function safeData({ url, "http.query": _query, "http.fragment": _fragment, ...data }: Data) {
  return typeof url === "string" ? { ...data, url: bare(url) } : data;
}

/**
 * What Sentry may keep of a breadcrumb. Console output is dropped whole: the reader's private text must not reach Sentry
 * by a stray log. A request keeps its path and loses the rest of its address, which can hold what the reader searched for.
 */
export function safeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === "console") return null;
  if (typeof breadcrumb.data?.url !== "string") return breadcrumb;
  return { ...breadcrumb, data: safeData(breadcrumb.data) };
}

/**
 * An error or a trace as Sentry may keep it. Both carry the breadcrumbs, and the native side adds its own after
 * beforeBreadcrumb has run, so they are cleaned at the send: beforeSend sees errors only, beforeSendTransaction the traces. A
 * trace's spans name the requests too.
 */
export const safeEvent = <E extends { breadcrumbs?: Breadcrumb[]; spans?: Span[] }>(
  event: E,
): E => ({
  ...event,
  breadcrumbs: event.breadcrumbs?.flatMap((breadcrumb) => safeBreadcrumb(breadcrumb) ?? []),
  spans: event.spans?.map((span) => ({
    ...span,
    ...(span.description && { description: bare(span.description) }),
    ...(span.data && { data: safeData(span.data) }),
  })),
});
