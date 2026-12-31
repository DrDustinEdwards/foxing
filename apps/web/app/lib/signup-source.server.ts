// The ?via= cookie, as Foxhound keeps it: the first source a browser follows is kept, and written on the account it
// makes (user.signup_source).
import { signupVia } from "@dustinedwards/site-runtime/signup-source";

import { SIGNUP_SOURCES, VIA } from "./signup-source";

/** The worker's `remember` sets the cookie on the first listing link a browser follows. */
export const listingVia = signupVia(SIGNUP_SOURCES, VIA);

/** The source this browser arrived from: the one it holds, else the one this very address names, whose cookie is on its way. */
export const viaOf = (request: Request) =>
  listingVia.held(request) ?? listingVia.named(new URL(request.url));

/** The source of the account this request makes: this browser's, else the one its emailed link carries. */
export function sourceAtSignup(request: Request) {
  const { origin, searchParams } = new URL(request.url);
  const welcome = searchParams.get("newUserCallbackURL");
  return (
    listingVia.held(request) ?? (welcome ? listingVia.named(URL.parse(welcome, origin)) : null)
  );
}
