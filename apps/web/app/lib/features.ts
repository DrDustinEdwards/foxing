// What a reader can do on foxing.app today: the one list behind /features and the Plus paywall.
// A change that ships something a reader can do adds its line here, and nothing is listed before it is live: what is not open yet
// is NOT_OPEN in packages/client/src/not-open.ts.
// test/features.test.ts fails on a new page that is named neither here nor in NOT_FEATURES.

/** How many classics the catalog holds, rounded down, as the site's own pages say it. */
export const CLASSICS = "1,400";

interface Feature {
  text: string;
  /** The pages (paths in routes.ts) where a reader does it. */
  pages: string[];
  /** One of the few lines /features shows under the section's name; the rest stand in its closing list. */
  lead?: true;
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
        text: `More than ${CLASSICS} books in the public domain in the United States, open to anyone, no account needed`,
        pages: ["books/:slug", "read/:slug"],
        lead: true,
      },
      {
        text: "Light, sepia, and dark pages, your type size, pages or scrolling",
        pages: [],
        lead: true,
      },
      { text: "How many minutes are left in the chapter you are reading", pages: [] },
      { text: "Finish a chapter from its last page and see how far you are", pages: [] },
      {
        text: "Your own DRM-free ebooks, EPUB or Kindle, several at once, private to you and yours to download",
        pages: ["own-books"],
        lead: true,
      },
      {
        text: "A Chrome extension that opens your own ebooks, shows which books are free to read, and saves books and quotes to Foxing",
        pages: ["extension"],
      },
      {
        text: "A free Grok bot that plans a short reading a day for any book and answers questions without spoilers",
        pages: ["foxing-reader"],
      },
      {
        text: "Your place, shelves, and notes in Claude, ChatGPT, Grok, and other AI apps you connect",
        pages: ["connector", "integrations", "connect"],
      },
      {
        text: "Books you read on a Kindle, in a library app, or on paper, kept on your shelf",
        pages: ["search"],
        lead: true,
      },
      {
        text: "Your page, percent, or time listened in those books, updated by hand and counted in your streak",
        pages: ["books/:slug"],
      },
      { text: "Your page in a book, kept even without an account", pages: [] },
      { text: "Definitions for any word you select, no account needed", pages: [] },
      { text: "Bookmarks, highlights, and notes, saved to your account", pages: ["highlights"] },
      { text: "A commonplace book for the passages and notes you keep", pages: ["commonplace"] },
    ],
  },
  {
    id: "find",
    label: "Find",
    heading: "Find your next one",
    items: [
      {
        text: "Search by title, author, character, or ISBN, even with the author misspelled",
        pages: ["search"],
        lead: true,
      },
      {
        text: "Search finds books Foxing does not carry too, with their covers, and one tap puts one on your shelf",
        pages: ["search"],
      },
      {
        text: "Browse by genre, era, or length, or by author",
        pages: ["books", "authors/:slug"],
        lead: true,
      },
      {
        text: "Award winners and book club picks",
        pages: ["awards", "awards/:slug", "picks", "picks/:clubSlug"],
        lead: true,
      },
      {
        text: "Suggestions from what you have read and liked",
        pages: ["find-next-book"],
        lead: true,
      },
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
        lead: true,
      },
      {
        text: "Bring your Goodreads or StoryGraph shelves with you, with covers, page counts, and series",
        pages: ["import"],
        lead: true,
      },
      {
        text: "A reading diary with ratings and reviews",
        pages: ["diary", "diary/new", "diary/:id/edit"],
        lead: true,
      },
      {
        text: "Goals, streaks, stats, and your year in books",
        pages: ["goals", "stats", "year/:year?", "u/:username/recap/:year"],
        lead: true,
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
        lead: true,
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
        lead: true,
      },
      { text: "Spoilers stay covered until you reach that chapter", pages: [], lead: true },
      { text: "See which chapter everyone in a group read has reached", pages: [] },
      { text: "Ranked polls for the next book, and a club shelf of what to read", pages: [] },
      { text: "Meetings with reminders and a list of who is coming", pages: [], lead: true },
      {
        text: "Replies, reactions, and pictures in the talk, with a description for readers who cannot see them",
        pages: [],
      },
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
      { text: "Sign in with a passkey, no password", pages: ["signup", "passkey"], lead: true },
      {
        text: "Choose what you hear about, and set quiet hours",
        pages: ["settings", "notifications"],
        lead: true,
      },
      {
        text: "Download your data, or delete your account for good",
        pages: ["delete-account"],
        lead: true,
      },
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

/** Pages that are not features: sign-in steps, site information, and admin. */
export const NOT_FEATURES = [
  "login",
  "sign-in/confirm",
  "oauth/authorize",
  "email/confirm",
  "email/unsubscribe",
  "onboarding",
  "me",
  "home",
  "guide",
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
  "foxing-reader/skill.md",
  "health",
  "*",
  "demos/stats",
  "demos/year",
  "demos/goals",
  "admin",
  "admin/*",
  "clubs/:slug/t/:threadId",
];
