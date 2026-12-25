// What a reader can do on foxing.app today: the one list behind /features and the Plus paywall.
// A change that ships something a reader can do adds its line here, and nothing is listed before it is live.
// test/features.test.ts fails on a new page that is named neither here nor in NOT_FEATURES.

/** How many classics the catalog holds, rounded down, as the site's own pages say it. */
export const CLASSICS = "1,400";

interface Feature {
  text: string;
  /** The pages (paths in routes.ts) where a reader does it. */
  pages: string[];
}

interface FeatureSection {
  id: string;
  label: string;
  heading: string;
  items: Feature[];
}

export const FEATURE_SECTIONS: FeatureSection[] = [
  {
    id: "read",
    label: "Read",
    heading: "Read the classics",
    items: [
      {
        text: `More than ${CLASSICS} public domain books, open to anyone, no account needed`,
        pages: ["books/:slug", "read/:slug"],
      },
      { text: "Light, sepia, and dark pages, your type size, pages or scrolling", pages: [] },
      { text: "How many minutes are left in the chapter you are reading", pages: [] },
      { text: "Finish a chapter from its last page and see how far you are", pages: [] },
      { text: "Your own DRM-free ebooks, EPUB or Kindle, private to you", pages: [] },
      { text: "Definitions for any word you select", pages: [] },
      { text: "Bookmarks, highlights, and notes, saved to your account", pages: ["highlights"] },
      { text: "A commonplace book for the passages you keep", pages: ["commonplace"] },
    ],
  },
  {
    id: "find",
    label: "Find",
    heading: "Find your next one",
    items: [
      { text: "Search that forgives a misspelled author", pages: ["search"] },
      { text: "Browse by genre, era, or length, or by author", pages: ["books", "authors/:slug"] },
      {
        text: "Award winners and celebrity club picks",
        pages: ["awards", "awards/:slug", "picks", "picks/:clubSlug"],
      },
      { text: "Suggestions from what you have read and liked", pages: ["find-next-book"] },
      {
        text: "Essays on the classics in the Journal",
        pages: [
          "journal",
          "journal/:slug",
          "journal/archive",
          "journal/tag/:tag",
          "journal/series/:series",
          "journal/rss.xml",
        ],
      },
    ],
  },
  {
    id: "track",
    label: "Track",
    heading: "Keep the record",
    items: [
      {
        text: "Want to read, reading, finished, paused, and abandoned, plus your own shelves",
        pages: ["library", "shelves/:id"],
      },
      { text: "Bring your Goodreads or StoryGraph shelves with you", pages: ["import"] },
      {
        text: "A reading diary with ratings and reviews",
        pages: ["diary", "diary/new", "diary/:id/edit"],
      },
      {
        text: "Goals, streaks, stats, and your year in books",
        pages: ["goals", "stats", "year/:year?", "u/:username/recap/:year"],
      },
      { text: "Lists you can share", pages: ["lists", "lists/new", "lists/:id", "lists/:id/edit"] },
      { text: "A Today page with your next chapter and how long it takes", pages: ["today"] },
    ],
  },
  {
    id: "together",
    label: "Together",
    heading: "Read with people",
    items: [
      {
        text: "Book clubs, public or by invitation, that read one book after another",
        pages: ["clubs", "clubs/new", "clubs/:slug", "join/:code"],
      },
      {
        text: "Group reads on a schedule, with talk for each chapter",
        pages: [
          "reads",
          "reads/new",
          "reads/:slug",
          "reads/:slug/lead",
          "reads/:slug/chapters/:chapterId",
          "reads/:slug/t/:threadId",
        ],
      },
      { text: "Spoilers stay covered until you reach that chapter", pages: [] },
      { text: "See which chapter everyone in a group read has reached", pages: [] },
      { text: "Ranked polls for the next book, and a club shelf of what to read", pages: [] },
      { text: "Meetings with reminders and a list of who is coming", pages: [] },
      { text: "Replies, reactions, and pictures in the talk", pages: [] },
      {
        text: "A discussion page for every book, locked by chapter",
        pages: ["books/:slug/talk", "books/:slug/talk/t/:threadId"],
      },
      { text: "Share your margin notes with your group", pages: [] },
      {
        text: "Keep a read's book with everyone's notes, and look back on your club's year",
        pages: ["reads/:slug/keepsake", "clubs/:slug/year/:year?"],
      },
      {
        text: "Follow readers, see what friends finish, and keep a close friends list",
        pages: ["people", "feed", "u/:username"],
      },
      {
        text: "A page for each meeting: the group's notes by chapter, who is ready, and whose turn to host",
        pages: ["meetings/:id"],
      },
      {
        text: "Messages between adults who share a club or a read, off until you turn them on",
        pages: ["messages", "messages/:id"],
      },
      { text: "Reporting, a word filter, and a person checking anything doubtful", pages: [] },
    ],
  },
  {
    id: "account",
    label: "Yours",
    heading: "Your account, your data",
    items: [
      { text: "Sign in with a passkey, no password", pages: ["signup", "passkey"] },
      {
        text: "Choose what you hear about, and set quiet hours",
        pages: ["settings", "notifications"],
      },
      { text: "Download your data, or delete your account for good", pages: ["delete-account"] },
    ],
  },
];

/** What Foxing Plus adds. AI helps you through a book; it never writes or talks for you. */
export const PLUS_FEATURES = [
  "Any passage explained from what you have read, or put in plain English",
  "The story so far and who's who, with no spoilers",
  "Your questions about the book answered",
  "Reasons behind your book suggestions",
];

/** Built, or partly built, and not open to readers yet. Listed on /admin/features only. */
export const NOT_OPEN: (Feature & { needs: string })[] = [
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
  // No link offers these until they open: then put Writers back in the header, the Books panel, the footer, Discover's ways,
  // and the search palette.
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
  { text: "iPhone and Android apps", needs: "Store accounts and release", pages: [] },
];

/** Whether readers can use the page at this route path yet. A page that offers something asks here first. */
export const isOpen = (page: string) => !NOT_OPEN.some((f) => f.pages.includes(page));

/** Pages that are not features: sign-in steps, site information, and admin. */
export const NOT_FEATURES = [
  "login",
  "sign-in/confirm",
  "email/confirm",
  "email/unsubscribe",
  "onboarding",
  "me",
  "home",
  "guide",
  "app-guide",
  "about",
  "features",
  "compare",
  "pricing",
  "privacy",
  "terms",
  "accessibility",
  "support",
  "book/:slug",
  "og/site",
  "og/book/:slug",
  "og/recap/:username/:year",
  "sitemap.xml",
  "llms.txt",
  "health",
  "*",
  "demos/stats",
  "demos/year",
  "demos/goals",
  "admin",
  "admin/*",
  "clubs/:slug/t/:threadId",
];
