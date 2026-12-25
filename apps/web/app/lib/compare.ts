// The table behind /compare. A cell about another company comes from that company's own page, linked in SOURCES, or is
// null: null draws as a dash, "not found on their pages", never "no". Re-open every source and move CHECKED when editing.

import { MONEY_OPEN } from "@foxing/client/not-open";
import { money } from "@foxing/client/read-words";
import {
  BOOK_SHARE_PERCENT,
  LEADER_SHARE_PERCENT,
  PLUS_PRICING,
} from "@foxing/core/billing/config";
import { CLASSICS } from "./features";

export const CHECKED = "December 22, 2026";

export const APPS = [
  "Foxing",
  "Goodreads",
  "StoryGraph",
  "Fable",
  "Bookclubs",
  "Kindle",
  "Substack",
];

/** Foxing's own part of what readers pay each other, as the other companies' is said. */
const SHARES = MONEY_OPEN
  ? `. ${100 - LEADER_SHARE_PERCENT}% of a paid seat or membership, ${100 - BOOK_SHARE_PERCENT}% of an ebook a writer sells`
  : "";

const BOTH = "iOS and Android";

/** Each row's cells are in the order of APPS. */
export const ROWS: { label: string; cells: (string | null)[] }[] = [
  {
    label: "Book clubs",
    cells: [
      "Free",
      "Free groups",
      "Free",
      "Free",
      "Free to join, host plans $60 to $228 a year",
      "Amazon Book Clubs closed March 2026",
      "Chat, free or paid",
    ],
  },
  {
    label: "Spoilers",
    cells: [
      "Covered until you reach the chapter",
      "Spoiler tags",
      "Covered until you reach the page",
      "Separate chapter rooms",
      null,
      null,
      null,
    ],
  },
  {
    label: "Read the book there",
    cells: [
      `${CLASSICS}+ classics free in your browser`,
      null,
      null,
      "Ebooks",
      null,
      "Ebooks",
      null,
    ],
  },
  {
    label: "Notes in the margins, shared",
    cells: [
      "Yes",
      "Kindle highlights",
      null,
      "Yes, in the ebook",
      null,
      "Highlights, on Goodreads",
      null,
    ],
  },
  {
    label: "Vote on the next book",
    cells: ["Yes", "Yes", "Yes", "Yes", "Yes, ranked on a $180 plan", null, null],
  },
  { label: "Meetings and RSVP", cells: ["Yes", null, "Yes", null, "Yes", null, null] },
  {
    label: "Shelves and reading record",
    cells: ["Yes", "Yes", "Yes", "Yes", "Shelves", null, null],
  },
  { label: "Phone apps", cells: ["On the way", BOTH, BOTH, BOTH, BOTH, BOTH, BOTH] },
  {
    label: "What costs money",
    cells: [
      `Plus, ${money(PLUS_PRICING.monthlyCents, "usd")} a month: AI that helps you through a book${SHARES}`,
      null,
      "Plus, $4.99 a month: deeper stats",
      "Ebooks",
      "Host and member plans",
      "Ebooks",
      "10% of what writers earn",
    ],
  },
];

export const SOURCES: { app: string; links: [string, string][] }[] = [
  {
    app: "Goodreads",
    links: [
      ["About", "https://www.goodreads.com/about/us"],
      ["Groups", "https://www.goodreads.com/group"],
      ["Polls", "https://www.goodreads.com/poll"],
      ["Spoiler tags", "https://www.goodreads.com/blog/show/261-spoiler-tags"],
      [
        "Kindle highlights",
        "https://www.goodreads.com/blog/show/1084-take-note-it-s-now-even-easier-to-share-your-kindle-notes-and-highlight/",
      ],
      ["Android app", "https://play.google.com/store/apps/details?id=com.goodreads"],
    ],
  },
  {
    app: "StoryGraph",
    links: [
      ["Book clubs", "https://roadmap.thestorygraph.com/changelog/book-clubs-"],
      [
        "Android app",
        "https://play.google.com/store/apps/details?id=com.thestorygraph.thestorygraph",
      ],
      [
        "iPhone app and Plus price",
        "https://apps.apple.com/us/app/storygraph-reading-tracker/id1570489264",
      ],
    ],
  },
  {
    app: "Fable",
    links: [
      ["Club features", "https://fable.co/club-features"],
      ["Android app", "https://play.google.com/store/apps/details?id=co.fable.fable"],
      ["iPhone app", "https://apps.apple.com/us/app/fable-stories-for-everyone/id1488170618"],
    ],
  },
  {
    app: "Bookclubs",
    links: [
      ["Home", "https://bookclubs.com/"],
      ["Host plans", "https://bookclubs.com/premium-pricing"],
      ["Member plans", "https://bookclubs.com/bookworm-pricing"],
    ],
  },
  {
    app: "Kindle",
    links: [
      ["Book clubs notice", "https://www.amazon.com/b?ie=UTF8&node=67557661011"],
      [
        "Android app: ebooks and highlights",
        "https://play.google.com/store/apps/details?id=com.amazon.kindle",
      ],
      ["iPhone app", "https://apps.apple.com/us/app/amazon-kindle/id302584613"],
      [
        "Highlights on Goodreads",
        "https://www.goodreads.com/blog/show/1084-take-note-it-s-now-even-easier-to-share-your-kindle-notes-and-highlight/",
      ],
    ],
  },
  { app: "Substack", links: [["Features", "https://substack.com/features"]] },
];
