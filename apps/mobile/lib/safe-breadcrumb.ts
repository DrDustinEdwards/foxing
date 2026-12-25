import type { Breadcrumb } from "@sentry/react-native";

/** An address without its query (a search, a cursor) and without the push token it may end in. */
const bare = (url: string) => url.replace(/[?#].*$/, "").replace(/\/push\/[^/]+$/, "/push/token");

/**
 * What Sentry may keep of a breadcrumb. Console output is dropped whole: the reader's private text must not reach Sentry
 * by a stray log. A request keeps its path and loses the rest of its address, which can hold what the reader searched for.
 */
export function safeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === "console") return null;
  // The native side keeps a request's query and fragment beside its address.
  const { url, "http.query": _query, "http.fragment": _fragment, ...data } = breadcrumb.data ?? {};
  if (typeof url !== "string") return breadcrumb;
  return { ...breadcrumb, data: { ...data, url: bare(url) } };
}
