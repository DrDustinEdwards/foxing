// What a reader can do on foxing.app today: the one list behind /features and the Plus paywall.
// A change that ships something a reader can do adds its line here, and nothing is listed before it is live: what is not open yet
// is NOT_OPEN in packages/client/src/not-open.ts.
// test/features.test.ts fails on a new page that is named neither here nor in NOT_FEATURES.

/** How many classics the catalog holds, rounded down, as the site's own pages say it. */
export const CLASSICS = "1,400";

interface Feature {
  text: string;
  /** On the first line of a group of like lines, the group's name: the Features page sets each group on its own ground. */
  group?: string;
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
        text: `More than ${CLASSICS} free classics to read`,
        group: "The reader",
        pages: ["books/:slug", "read/:slug"],
      },
      {
        text: "Choose light, sepia, or dark pages, your type size, and pages or scrolling",
        pages: [],
      },
      { text: "How many minutes are left in the chapter you are reading", pages: [] },
      { text: "Finish a chapter from its last page and see how far you are", pages: [] },
      { text: "Definitions for any word you select", pages: [] },
      { text: "Your page in a book is kept even without an account", pages: [] },
      {
        text: "Bookmarks, highlights, and notes saved to your account",
        group: "Notes and highlights",
        pages: ["highlights"],
      },
      { text: "A commonplace book for the passages and notes you keep", pages: ["commonplace"] },
      {
        text: "DRM-free EPUB and Kindle books you add stay private and yours to download",
        group: "Your own books",
        pages: ["own-books"],
      },
      {
        text: "A Chrome extension that opens your own ebooks",
        pages: ["extension"],
      },
      { text: "The extension shows which books are free to read", pages: [] },
      { text: "The extension saves books and quotes to Foxing", pages: [] },
      {
        text: "Your place, shelves, and notes in Claude, ChatGPT, Grok, and other AI apps",
        group: "AI apps",
        pages: ["connector", "integrations", "connect"],
      },
      {
        text: "A free Grok bot plans a short daily reading and answers without spoilers",
        pages: ["foxing-reader"],
      },
    ],
  },
  {
    id: "find",
    label: "Find",
    heading: "Find your next one",
    items: [
      {
        text: "Search by title, author, character, or ISBN even when a name is misspelled",
        group: "Search",
        pages: ["search"],
      },
      { text: "Search also finds books Foxing does not carry", pages: ["search"] },
      { text: "Put those books on a shelf without leaving the search", pages: [] },
      {
        text: "Browse by genre, era, length, or author",
        group: "Browse",
        pages: ["books", "authors/:slug"],
      },
      {
        text: "Award winners and book club picks",
        pages: ["awards", "awards/:slug", "picks", "picks/:clubSlug"],
      },
      {
        text: "Suggestions from what you have read and liked",
        pages: ["find-next-book"],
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
      { text: "Charts in essays, with their numbers to download", pages: ["journal/:slug"] },
    ],
  },
  {
    id: "yours",
    label: "Yours",
    heading: "Your reading, your account",
    items: [
      {
        text: "Want to read, reading, finished, paused, abandoned, and your own shelves",
        group: "Your shelves",
        pages: ["library", "shelves/:id"],
      },
      {
        text: "Bring your Goodreads or StoryGraph shelves with covers, page counts, and series",
        pages: ["import"],
      },
      {
        text: "A shelf for the books you read on a Kindle, in a library app, or on paper",
        pages: ["search"],
      },
      { text: "Lists you can share", pages: ["lists", "lists/new", "lists/:id", "lists/:id/edit"] },
      {
        text: "A reading diary with ratings and reviews",
        group: "Your record",
        pages: ["diary", "diary/new", "diary/:id/edit"],
      },
      {
        text: "Reading goals and streaks",
        pages: ["goals"],
      },
      {
        text: "Stats and your year in books",
        pages: ["stats", "year/:year?", "u/:username/recap/:year"],
      },
      { text: "A Today page with your next chapter and how long it takes", pages: ["today"] },
      {
        text: "Log a page, percent, or time listened and it counts in your streak",
        pages: ["books/:slug"],
      },
      { text: "Keep your profile public or private", group: "Privacy", pages: [] },
      { text: "Share your reading progress or keep it to yourself", pages: [] },
      { text: "Choose who sees your highlights and notes", pages: [] },
      {
        text: "Sign in with a passkey instead of a password",
        group: "Your account",
        pages: ["signup", "passkey"],
      },
      { text: "See every signed-in device and sign any of them out", pages: [] },
      {
        text: "Choose what you hear about and set quiet hours",
        pages: ["settings", "notifications"],
      },
      {
        text: "Download your data or delete your account for good",
        pages: ["delete-account"],
      },
    ],
  },
  {
    id: "together",
    label: "Together",
    heading: "Read with people",
    items: [
      {
        text: "Public or invitation book clubs that read one book after another",
        group: "Clubs and meetings",
        pages: ["clubs", "clubs/new", "clubs/:slug", "join/:code"],
      },
      {
        text: "Group reads on a schedule with talk for each chapter",
        pages: [
          "reads",
          "reads/new",
          "reads/:slug",
          "reads/:slug/lead",
          "reads/:slug/chapters/:chapterId",
          "reads/:slug/t/:threadId",
        ],
      },
      { text: "Ranked polls for the next book and a club shelf of what to read", pages: [] },
      { text: "Meetings with reminders and a list of who is coming", pages: [] },
      {
        text: "A page for each meeting with the group's notes, who is ready, and who hosts",
        pages: ["meetings/:id"],
      },
      { text: "Spoilers stay covered until you reach that chapter", group: "The talk", pages: [] },
      { text: "See which chapter everyone in a group read has reached", pages: [] },
      {
        text: "Replies, reactions, and pictures with descriptions in the chapter talk",
        pages: [],
      },
      {
        text: "A discussion page for every book that opens chapter by chapter",
        pages: ["books/:slug/talk", "books/:slug/talk/t/:threadId"],
      },
      { text: "Share your margin notes with your group", pages: [] },
      {
        text: "Keep the book with everyone's notes after a group read ends",
        pages: ["reads/:slug/keepsake"],
      },
      { text: "Look back on your club's year", pages: ["clubs/:slug/year/:year?"] },
      {
        text: "Follow readers, see what friends finish, and keep a close friends list",
        group: "People and safety",
        pages: ["people", "feed", "u/:username"],
      },
      {
        text: "Private messages with club adults stay off until you turn them on",
        pages: ["messages", "messages/:id"],
      },
      {
        text: "Report anything wrong",
        pages: [],
      },
      { text: "A word filter catches the worst and a person checks the rest", pages: [] },
    ],
  },
];

/** What Foxing Plus adds. AI helps you through a book; it never writes or talks for you. */
export const PLUS_FEATURES = [
  "Any passage explained or put in plain English",
  "A recap of the story so far without spoilers",
  "A who's who for every character you have met",
  "Answers to your questions about the book",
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
