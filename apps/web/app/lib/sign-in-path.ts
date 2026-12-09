import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";

export function signInFrom(request: Request) {
  const url = new URL(request.url);
  return signInHref(url.pathname + url.search);
}
