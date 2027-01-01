// What hovering over a link never fetches. A signed-out reader's page prefetches by the speculation rules the Worker sends
// (workers/app.ts); a signed-in reader's by Capsomer's Link (root.tsx), whose fetch runs the page's loader.

/** Pages whose loader marks what it shows as seen, so a pointer resting on the link would mark it unopened. */
export const MARKS_SEEN = ["/messages/:id", "/reads/:slug/t", "/books/:slug/talk/t"];

/**
 * For the speculation rules, beyond site-runtime's own: the private pages (routes.ts, the private layout: a signed-out visitor is only
 * sent to sign in), the reader, which is a whole app, and the pictures. A rule is a plain prefix, so the one
 * link to a book's talk sits in a box marked data-no-prefetch instead (book-detail.tsx). test/prefetch.test.ts checks that no private page is missing.
 */
export const NO_PREFETCH = [
  "/today",
  "/home",
  "/onboarding",
  "/passkey",
  "/me",
  "/settings",
  "/connect",
  "/oauth",
  "/library",
  "/import",
  "/shelves",
  "/reads",
  "/messages",
  "/meetings",
  "/payouts",
  "/clubs",
  "/join",
  "/gifts",
  "/write",
  "/feed",
  "/people",
  "/diary",
  "/lists",
  "/notifications",
  "/vocabulary",
  "/commonplace",
  "/highlights",
  "/stats",
  "/goals",
  "/year",
  "/find-next-book",
  "/book",
  "/sign-in",
  "/read",
  "/og",
];
