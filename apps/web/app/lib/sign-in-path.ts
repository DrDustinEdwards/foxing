import { safeNextPath } from "@dustinedwards/site-runtime/sign-in-form";
import { SIGN_IN_PATH, signInHref } from "@dustinedwards/site-runtime/sign-in-path";

/** `path` (the sign-in page unless another is named) with this address as its `?next=`, to come back to. */
export function signInFrom(request: Request, path: string = SIGN_IN_PATH) {
  const url = new URL(request.url);
  // A move within the site asks for the page's data (`/me.data`, `/_.data`, `_routes`): the address to come back to is the page's.
  url.pathname = url.pathname.replace(/\/_(root)?\.data$/, "/").replace(/\.data$/, "");
  url.searchParams.delete("_routes");
  return signInHref(url.pathname + url.search).replace(SIGN_IN_PATH, path);
}

/** Where an address says to go afterwards, when it says so: a path on this site. */
export function nextFrom(request: Request) {
  const next = new URL(request.url).searchParams.get("next");
  return next ? safeNextPath(next, { fallback: "/me" }) : null;
}
