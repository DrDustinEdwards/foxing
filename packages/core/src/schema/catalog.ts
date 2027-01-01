// Community books are first-class; readability is derived, not a column: a book with a file (epub_url) can be read by whoever may
// see it, and the public book page offers only a catalog one (repositories/catalog/books.ts toCard, isReadable).
import { sql } from "drizzle-orm";
import {
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { bool, cascadeFk, createdAt, idPk, json, ts, updatedAt } from "./_helpers";
import { user } from "./auth";

export const books = sqliteTable(
  "books",
  {
    id: idPk(),
    gutenbergId: integer("gutenberg_id"),
    title: text("title").notNull(),
    author: text("author").notNull(),
    authorSlug: text("author_slug"),
    slug: text("slug").notNull().unique(),
    description: text("description"),
    coverUrl: text("cover_url"),
    /** The hue (OKLCH, 0 to 359) of the cover's one clear color, for the book page's header; none for a brown or gray cover. */
    coverHue: integer("cover_hue"),
    epubUrl: text("epub_url"),
    source: text("source").notNull(),
    sourceType: text("source_type").notNull(), // catalog | community | upload | release
    language: text("language").notNull(),
    subjects: json<string[]>("subjects"),
    wordCount: integer("word_count"),
    /** Its length in pages, as Open Library gives it: the median of the work's editions. */
    pageCount: integer("page_count"),
    publicationYear: integer("publication_year"),
    /** Shown instead of the year: an approximate date or a span. */
    yearLabel: text("year_label"),
    publisher: text("publisher"),
    seriesName: text("series_name"),
    seriesOrder: real("series_order"),
    isbn: text("isbn"),
    isbn13: text("isbn13"),
    /** The work on Open Library ("OL27448W") a reader added this book from (domain/elsewhere.ts). */
    openLibraryKey: text("open_library_key"),
    amazonUrl: text("amazon_url"),
    bookshopUrl: text("bookshop_url"),
    isStaffPick: bool("is_staff_pick").notNull().default(false),
    staffPickNote: text("staff_pick_note"),
    weightedRating: real("weighted_rating"),
    ratingCount: integer("rating_count").notNull().default(0),
    addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
    // A withdrawn release: by the writer, active seats keep the files; by an admin, the files close to everyone.
    withdrawnAt: ts("withdrawn_at"),
    withdrawnBy: text("withdrawn_by"), // writer | admin
    // A release on its writer's page: its first chapters are free as they open (null: not on the page), and later ones this many days
    // after they open to members (null: never, 0: with the members).
    freeChapters: integer("free_chapters"),
    freeAfterDays: integer("free_after_days"),
    priceCents: integer("price_cents"), // the finished ebook, sold from its writer's page; null: not for sale
    openToClubs: bool("open_to_clubs").notNull().default(false), // a release other people may pick for a read
    aiAllowed: bool("ai_allowed"), // null: yes for a classic, no for anything else
    // An upload or an imported release being unpacked; null when nothing had to be.
    fileStatus: text("file_status"), // preparing | ready | failed
    fileProblem: text("file_problem"),
    // What an upload takes in storage: the file as it came, then that and the files made from it.
    fileBytes: integer("file_bytes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("books_source_title_idx").on(t.sourceType, sql`title COLLATE NOCASE`),
    index("books_isbn13_idx").on(t.isbn13),
    uniqueIndex("books_open_library_key_uq").on(t.openLibraryKey),
    index("books_on_page_idx")
      .on(t.addedBy)
      .where(sql`free_chapters IS NOT NULL`),
    index("books_author_source_idx").on(t.authorSlug, t.sourceType, t.publicationYear),
    index("books_added_by_idx")
      .on(t.addedBy, t.sourceType)
      .where(sql`added_by IS NOT NULL`),
    index("books_series_idx")
      .on(t.seriesName, t.seriesOrder)
      .where(sql`series_name IS NOT NULL`),
  ],
);

/** One piece of a chapter: `from` up to `to` (0 to 1) of the file at `href`. `weight` is the length of its text, in characters. */
export type ChapterSpan = { href: string; from: number; to: number; weight: number };

// Ids never change, so notes, threads and reading records can hang off them. A chapter runs from its contents entry to the next one,
// so it can cover part of a file or several; `spans` lists the pieces, and a position belongs to the chapter whose piece holds it.
export const bookChapters = sqliteTable(
  "book_chapters",
  {
    id: idPk(),
    bookId: cascadeFk("book_id", () => books.id),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    href: text("href"), // null when Foxing has no text (a listing)
    fragment: text("fragment"),
    startProgression: real("start_progression").notNull().default(0),
    spans: json<ChapterSpan[]>("spans"), // null when Foxing has no text
    isBody: bool("is_body").notNull().default(true),
    status: text("status").notNull().default("ready"), // draft | ready
    readyAt: ts("ready_at"), // a due chapter that was not ready opens at this time
    contentVersion: integer("content_version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // coalesce: SQLite counts two null fragments as different.
    uniqueIndex("book_chapters_place_uq").on(t.bookId, t.href, sql`coalesce(${t.fragment}, '')`),
    index("book_chapters_book_idx").on(t.bookId, t.position),
  ],
);

// Why a release may be shared.
export const bookRights = sqliteTable("book_rights", {
  bookId: text("book_id")
    .primaryKey()
    .references(() => books.id, { onDelete: "cascade" }),
  basis: text("basis").notNull(), // own_work | licensed | public_domain
  statement: text("statement").notNull(),
  statedBy: text("stated_by").references(() => user.id, { onDelete: "set null" }),
  statedAt: ts("stated_at").notNull(),
  notInSelectAt: ts("not_in_select_at"), // when the writer said the book is not in Amazon's KDP Select
});

export const bookAwards = sqliteTable(
  "book_awards",
  {
    id: idPk(),
    bookId: cascadeFk("book_id", () => books.id),
    awardSlug: text("award_slug").notNull(),
    awardName: text("award_name").notNull(),
    year: integer("year"),
    distinction: text("distinction").notNull(),
    scope: text("scope").notNull(),
    url: text("url"),
    createdAt: createdAt(),
  },
  (t) => [
    index("book_awards_book_id_idx").on(t.bookId),
    index("book_awards_slug_idx").on(t.awardSlug),
  ],
);

export const externalBookClubs = sqliteTable("external_book_clubs", {
  id: idPk(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  shortName: text("short_name").notNull(),
  description: text("description"),
  curator: text("curator"),
  websiteUrl: text("website_url"),
  logoUrl: text("logo_url"),
  focus: text("focus"),
  eras: json<string[]>("eras"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: bool("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const externalBookClubPicks = sqliteTable(
  "external_book_club_picks",
  {
    id: idPk(),
    clubId: cascadeFk("club_id", () => externalBookClubs.id),
    bookId: text("book_id").references(() => books.id, { onDelete: "set null" }),
    pickMonth: integer("pick_month"),
    pickYear: integer("pick_year"),
    category: text("category"),
    officialUrl: text("official_url"),
    notes: text("notes"),
    curatorQuote: text("curator_quote"),
    isPublished: bool("is_published").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("external_picks_club_published_idx").on(t.clubId, t.isPublished),
    uniqueIndex("external_picks_month_uq").on(t.clubId, t.pickYear, t.pickMonth),
  ],
);

export const bookOfTheMonth = sqliteTable(
  "book_of_the_month",
  {
    id: idPk(),
    bookId: text("book_id").references(() => books.id, { onDelete: "set null" }),
    year: integer("year").notNull(),
    month: integer("month").notNull(),
    category: text("category"),
    curatorNote: text("curator_note"),
    amazonUrl: text("amazon_url"),
    bookshopUrl: text("bookshop_url"),
    isPublished: bool("is_published").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("book_of_the_month_month_uq").on(t.year, t.month)],
);

export const journalPosts = sqliteTable(
  "journal_posts",
  {
    id: idPk(),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    content: text("content").notNull(),
    excerpt: text("excerpt"),
    coverImageUrl: text("cover_image_url"),
    coverImageAlt: text("cover_image_alt"),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    tags: json<string[]>("tags"),
    featured: bool("featured").notNull().default(false),
    isPublished: bool("is_published").notNull().default(false),
    publishedAt: ts("published_at"),
    showPublishedAt: bool("show_published_at").notNull().default(true),
    showUpdatedAt: bool("show_updated_at").notNull().default(true),
    ogTitle: text("og_title"),
    ogDescription: text("og_description"),
    canonicalUrl: text("canonical_url"),
    ogImageUrl: text("og_image_url"),
    ogImageAlt: text("og_image_alt"),
    noindex: bool("noindex").notNull().default(false),
    readingTimeMinutes: integer("reading_time_minutes"),
    // Series name and place in it (site-api's series, seriesPart); both null outside a series.
    series: text("series"),
    seriesPart: integer("series_part"),
    // Carrel's content trash: set when the post is trashed (off the Journal); site-api's maintenance deletes it 30 days on.
    trashedAt: ts("trashed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("journal_posts_published_idx").on(t.isPublished, t.publishedAt)],
);

// Old addresses of renamed Journal posts: /journal/<from_slug> answers a 301 to /journal/<to_slug>. A later rename repoints
// every row at the newest slug, so there are no chains.
export const journalSlugRedirects = sqliteTable("journal_slug_redirects", {
  fromSlug: text("from_slug").primaryKey(),
  toSlug: text("to_slug").notNull(),
  createdAt: createdAt(),
});

export type JournalVersionFields = {
  slug: string;
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  tags: string[];
  featured: boolean;
  series: string | null;
  seriesPart: number | null;
  // site-api's search fields; absent on a version kept before they were.
  ogTitle?: string | null;
  ogDescription?: string | null;
  ogImageUrl?: string | null;
  ogImageAlt?: string | null;
  canonicalUrl?: string | null;
  noindex?: boolean;
};

export const journalPostVersions = sqliteTable(
  "journal_post_versions",
  {
    id: idPk(),
    postId: cascadeFk("post_id", () => journalPosts.id),
    title: text("title").notNull(),
    content: text("content").notNull(),
    excerpt: text("excerpt"),
    savedAt: ts("saved_at").notNull(),
    savedBy: text("saved_by").references(() => user.id, { onDelete: "set null" }),
    // The rest of the post as it stood (null on a version saved before history kept it), its
    // credited author, and the write that replaced it: a save, a publish, an unpublish or a rename.
    fields: json<JournalVersionFields>("fields"),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    event: text("event"),
  },
  (t) => [index("journal_post_versions_post_id_idx").on(t.postId)],
);

// Prelum's HTML for a Journal post a public page renders on a cache miss, stored so the next miss in another data center reads it
// instead of rendering again. A key is "<generation>:<Prelum version>:<deployed Worker version>:<scope>:<hash of the source>"; the
// "~gen" row's `html` is the generation, which every purge of the stored pages raises, so a row is as fresh as the edge copy
// (renderMemoRepo explains the rest). Rows no read can reach are deleted.
export const renderMemo = sqliteTable(
  "render_memo",
  {
    key: text("key").primaryKey(),
    html: text("html").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("render_memo_created_at_idx").on(t.createdAt)],
);

export const bookAiCache = sqliteTable(
  "book_ai_cache",
  {
    bookId: cascadeFk("book_id", () => books.id),
    action: text("action").notNull(),
    content: text("content", { mode: "json" }).notNull(),
    model: text("model"),
    generatedAt: ts("generated_at").notNull(),
    // The fact-check of this text (companion/fact-check.ts); checked_at is null until it runs. `original` keeps the
    // text a correction replaced, so a check can be audited or undone; it is null when the text was left as it was.
    verdict: text("verdict"), // ok | fixed | withheld
    issues: json<string[]>("issues"),
    original: text("original", { mode: "json" }),
    costMicros: integer("cost_micros"),
    checkedAt: ts("checked_at"),
    // Set when the fact-check gave up on this text (a truncated reply or three failed attempts). Every attempt is a
    // billed model call, so findBooksNeedingFactCheck skips a text for FACT_CHECK_RETRY_AFTER_MS after this; a
    // regenerated text or a saved check clears it.
    checkFailedAt: ts("check_failed_at"),
  },
  (t) => [primaryKey({ columns: [t.bookId, t.action] })],
);
