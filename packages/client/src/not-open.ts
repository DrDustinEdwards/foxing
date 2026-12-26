// What is built, or partly built, and not open to readers yet: the one list the web and the phone both ask. A page named here
// answers 404 (its loader calls requireOpen, apps/web/app/lib/open.server.ts), no link or form offers it, the phone keeps its
// screen shut (apps/mobile/lib/closed-screens.ts), and /admin/features lists it. To open a feature, delete its entry here and add
// its line to apps/web/app/lib/features.ts.

interface NotOpen {
  text: string;
  needs: string;
  /** The web pages (paths in apps/web/app/routes.ts) that stay closed with it. */
  pages: string[];
}

export const NOT_OPEN: NotOpen[] = [
  {
    text: "Paid reads, club dues, tickets, gifted seats, donations, and payouts",
    needs: "A proven run with real Stripe, and its webhook and key settings",
    pages: ["payouts", "gifts/:code"],
  },
  {
    text: "Writers release their own books chapter by chapter",
    needs: "A walk through it on the live site",
    pages: ["write", "write/new", "write/:id"],
  },
  // Nothing links these while they are closed. When they open, put Writers back in the header's Books panel, the footer,
  // Discover's ways, and the search palette.
  {
    text: "Writers' pages: followers, memberships, support, and selling the finished ebook",
    needs: "A walk through it on the live site, and a writer's payout proven with Stripe Connect",
    pages: ["writers", "writers/:username", "write/page"],
  },
  {
    text: "Video rooms for meetings and quiet reading",
    needs: "The Cloudflare video keys",
    pages: ["reads/:slug/meetings/:meetingId/room"],
  },
  {
    text: "The Foxing shop",
    needs: "Products on the shelves",
    pages: ["shop", "shop/thanks", "shop/item/:id", "shop/:theme"],
  },
  { text: "Book of the Month", needs: "A published pick", pages: ["book-of-the-month"] },
  { text: "Saved words", needs: "The phone app, which fills the list", pages: ["vocabulary"] },
  // Opening it also takes the store's address in apps/web/app/routes/extension.tsx.
  {
    text: "The Chrome extension: your own ebooks in Chrome, tags on store pages, and books and quotes sent to Foxing",
    needs: "Its listing in the Chrome Web Store (apps/web/extension/CHROMEWEBSTORE.md)",
    pages: ["extension"],
  },
  {
    text: "iPhone and Android apps",
    needs: "Store accounts and release",
    pages: ["app-guide"],
  },
];

/** Whether readers can use the page at this route path yet. Whatever offers a page, or what it does, asks here first. */
export const isOpen = (page: string) => !NOT_OPEN.some((f) => f.pages.includes(page));

/** The same for the address of a page with one fixed address, such as "/payouts": lists of links filter by it. */
export const linkOpen = (to: string) => isOpen(to.slice(1));

/** What has no page of its own opens with the page that does: a price on a read, dues, tickets, shared costs, gifts, and donations. */
export const MONEY_OPEN = isOpen("payouts");
/** Writers' books and pages, wherever they are linked or listed. */
export const WRITERS_OPEN = isOpen("writers");
/** A meeting held in a Foxing video room. */
export const VIDEO_OPEN = isOpen("reads/:slug/meetings/:meetingId/room");
