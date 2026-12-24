// Public catalog reads in their /api/v1 wire shape (@foxing/types). Nothing but readerPage depends on the viewer, so all the others are safe to cache at the edge.
import type * as W from "@foxing/types";
import { type AffiliateConfig, buyLinks } from "../config/affiliate";
import { isTemplateDescription } from "../domain/catalog-health";
import type { Db } from "../db";
import { listChapters } from "../domain/chapters";
import { bookAccess, mayOpenChapter } from "../domain/read-gate";
import { activeAnnouncements } from "../repositories/admin-announcements";
import * as catalogRepo from "../repositories/catalog";
import * as clubsRepo from "../repositories/clubs";
import * as companionRepo from "../repositories/companion";
import * as diaryRepo from "../repositories/diary";
import * as libraryRepo from "../repositories/library";
import * as profilesRepo from "../repositories/profiles";
import * as readerSocial from "../repositories/reader-social";
import { readCards } from "./reads";
import { ms } from "./wire";
import { DAY_MS } from "../time";

/** GET /announcements: Foxing's own notices to every reader, at most one a placement. */
export async function announcements(db: Db): Promise<W.Announcement[]> {
  return (await activeAnnouncements(db)).map((a) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    placement: a.placement as W.Announcement["placement"],
    linkUrl: a.linkUrl,
    linkLabel: a.linkLabel ?? "Read more",
  }));
}

async function peopleAndClubs(db: Db, q: string, limit: number) {
  const [people, clubs] = await Promise.all([
    profilesRepo.searchProfiles(db, q, limit),
    clubsRepo.searchClubs(db, q, limit),
  ]);
  return {
    people: people.map((p) => ({ username: p.username, displayName: p.displayName ?? p.username })),
    clubs,
  };
}

export async function suggest(db: Db, q: string): Promise<W.SearchSuggest> {
  if (q.trim().length < 2) return { books: [], authors: [], people: [], clubs: [] };
  const [books, authors, groups] = await Promise.all([
    catalogRepo.suggest(db, q, 6),
    catalogRepo.searchAuthors(db, q, 4),
    peopleAndClubs(db, q, 4),
  ]);
  return {
    books: books.map((b) => ({
      id: b.id,
      slug: b.slug,
      title: b.title,
      author: b.author,
      coverUrl: b.coverUrl,
    })),
    authors: authors.map((a) => ({ slug: a.authorSlug, name: a.author, bookCount: a.bookCount })),
    ...groups,
  };
}

export async function discover(db: Db, now = Date.now()): Promise<W.DiscoverPage> {
  const [todaysPick, staffPicks, awardWinners, trending, newest, reads, genres] = await Promise.all(
    [
      catalogRepo.getTodaysPick(db),
      catalogRepo.listStaffPicks(db, 10),
      catalogRepo.listStarterBooks(db, 10),
      catalogRepo.listTrending(db, now - 30 * DAY_MS, 10),
      catalogRepo.listNewest(db, 10),
      clubsRepo.listPublicClubs(db, 6).then((reads) => readCards(db, reads)),
      catalogRepo.getGenreFacets(db, 18),
    ],
  );
  const bucket = ({ slug, label }: catalogRepo.Bucket) => ({ slug, label });
  return {
    todaysPick,
    staffPicks,
    awardWinners,
    trending,
    newest,
    reads,
    genres,
    eras: catalogRepo.ERA_BUCKETS.map(bucket),
    lengths: catalogRepo.LENGTH_BUCKETS.map(bucket),
  };
}

/** The signed-out home page: today's pick, and what readers opened this month, filled up with the newest books. */
export async function home(db: Db, now = Date.now()) {
  const [pick, trending, newest, { total }] = await Promise.all([
    catalogRepo.getTodaysPick(db),
    catalogRepo.listTrending(db, now - 30 * DAY_MS, 10),
    catalogRepo.listNewest(db, 10),
    catalogRepo.listBooks(db, { pageSize: 1 }),
  ]);
  const books = [...new Map([...trending, ...newest].map((b) => [b.id, b])).values()].slice(0, 10);
  return { pick, books, total };
}

const BROWSE_SORTS = new Set(["awards", "title", "year-desc", "year-asc"]);

export interface CatalogQuery {
  subject?: string | null;
  era?: string | null;
  length?: string | null;
  sort?: string | null;
  page?: number;
}

export async function browse(db: Db, query: CatalogQuery): Promise<W.BrowsePage> {
  const [result, genres] = await Promise.all([
    catalogRepo.listBooks(db, {
      subject: catalogRepo.toGenres([query.subject ?? ""])[0],
      era: query.era || undefined,
      length: query.length || undefined,
      sort: BROWSE_SORTS.has(query.sort ?? "")
        ? (query.sort as catalogRepo.BrowseParams["sort"])
        : undefined,
      page: query.page,
    }),
    catalogRepo.getGenreFacets(db, 18),
  ]);
  return {
    books: result.books,
    total: result.total,
    page: result.page,
    pageCount: result.pageCount,
    genres,
  };
}

export async function search(db: Db, q: string, query: CatalogQuery): Promise<W.SearchPage> {
  const term = q.trim();
  if (!term) {
    return {
      q: term,
      books: [],
      total: 0,
      page: 1,
      pageCount: 1,
      fuzzy: false,
      authors: [],
      people: [],
      clubs: [],
      genres: [],
    };
  }
  const [result, authors, groups, genres] = await Promise.all([
    catalogRepo.searchCatalog(db, term, {
      page: query.page,
      subject: catalogRepo.toGenres([query.subject ?? ""])[0],
      era: query.era,
      length: query.length,
    }),
    catalogRepo.searchAuthors(db, term, 8),
    peopleAndClubs(db, term, 8),
    catalogRepo.getGenreFacets(db, 12),
  ]);
  return {
    q: term,
    books: result.books,
    total: result.total,
    page: result.page,
    pageCount: result.pageCount,
    fuzzy: result.fuzzy,
    authors: authors.map((a) => ({ slug: a.authorSlug, name: a.author, bookCount: a.bookCount })),
    ...groups,
    genres,
  };
}

function cachedText(row: { content: unknown } | undefined): string | null {
  return typeof row?.content === "string" && row.content.trim() ? row.content : null;
}

export async function author(db: Db, slug: string): Promise<W.AuthorPage | null> {
  const found = await catalogRepo.getAuthor(db, slug);
  if (!found) return null;
  const bio = found.books[0]
    ? await companionRepo.getCachedAction(db, found.books[0].id, "author_bio")
    : null;
  return { ...found, bio: cachedText(bio ?? undefined) };
}

type BookFacts = Omit<W.BookPage, "nextInSeries" | "reviews" | "popular" | "readerCount">;

/** What the web page of a book shows. The phone's bookPage adds what its readers made of it. */
export async function bookFacts(
  db: Db,
  idOrSlug: string,
  affiliate: AffiliateConfig = {},
): Promise<BookFacts | null> {
  const book = await catalogRepo.getPublicBook(db, idOrSlug);
  return book && factsOf(db, book, affiliate);
}

export async function bookPage(
  db: Db,
  idOrSlug: string,
  affiliate: AffiliateConfig = {},
): Promise<W.BookPage | null> {
  const book = await catalogRepo.getPublicBook(db, idOrSlug);
  if (!book) return null;
  const [facts, nextInSeries, reviews, popular, readerCount] = await Promise.all([
    factsOf(db, book, affiliate),
    catalogRepo.getNextInSeries(db, book),
    diaryRepo.listPublicReviewsForBook(db, book.id, 3),
    readerSocial.popularHighlights(db, book.id),
    libraryRepo.countReaders(db, book.id),
  ]);
  const reviewers = await profilesRepo.getProfileSummaries(
    db,
    reviews.map((r) => r.userId),
  );
  return {
    ...facts,
    nextInSeries,
    reviews: reviews.map((r) => ({
      id: r.id,
      author: reviewers.get(r.userId) ?? null,
      ratingHalf: r.ratingHalf,
      review: r.review ?? "",
      containsSpoilers: r.containsSpoilers,
      logDate: ms(r.logDate),
    })),
    popular,
    readerCount,
  };
}

async function factsOf(
  db: Db,
  book: catalogRepo.Book,
  affiliate: AffiliateConfig,
): Promise<BookFacts> {
  const [awards, related, byAuthor, cached, reads] = await Promise.all([
    catalogRepo.getBookAwards(db, book.id),
    catalogRepo.getRelatedBooks(db, book, 6),
    book.authorSlug ? catalogRepo.listBooksByAuthorSlug(db, book.authorSlug) : [],
    companionRepo.listCachedActions(db, book.id),
    clubsRepo.listPublicClubsReading(db, book.id).then((rows) => readCards(db, rows)),
  ]);
  const ai = new Map(cached.map((c) => [c.action, c]));

  return {
    book: {
      id: book.id,
      slug: book.slug,
      title: book.title,
      author: book.author,
      authorSlug: byAuthor.length ? book.authorSlug : null,
      coverUrl: book.coverUrl,
      publicationYear: book.publicationYear,
      yearLabel: book.yearLabel,
      readable: catalogRepo.isReadable(book),
      // Template filler ("A thoughtful and enduring work by ...") describes nothing, so the page shows none.
      description: isTemplateDescription(book.description) ? null : book.description,
      language: book.language,
      wordCount: book.wordCount,
      subjects: catalogRepo.toGenres(book.subjects),
      moodTags: book.moodTags ?? [],
      contentWarnings: book.contentWarnings ?? [],
      pacing: book.pacing,
      seriesName: book.seriesName,
      seriesOrder: book.seriesOrder,
      isbn13: book.isbn13,
      publisher: book.publisher,
      rating: book.weightedRating,
      ratingCount: book.ratingCount,
      community: book.sourceType === "community",
    },
    buys: buyLinks(book, affiliate),
    awards,
    related,
    moreByAuthor: byAuthor.filter((b) => b.id !== book.id).slice(0, 6),
    ai: {
      description: cachedText(ai.get("book_description")),
      authorBio: cachedText(ai.get("author_bio")),
      similarBooks: cachedText(ai.get("similar_books")),
      readingOrder: cachedText(ai.get("reading_order")),
    },
    reads,
  };
}

/** The first page of a chapter. Readium takes a progression of exactly 0 for none given. */
const startOf = (href: string, fragment: string | null): W.Locator => ({
  href,
  type: "application/xhtml+xml",
  locations: fragment ? { fragments: [fragment] } : { progression: 1e-9 },
});

/** Null when the book is missing or has no file. */
export async function readerPage(
  db: Db,
  userId: string | null,
  idOrSlug: string,
  /** Opens at the start of this chapter, unless the reader's place is already in it. */
  chapterId?: string | null,
): Promise<{ page: W.ReaderPage; row: catalogRepo.Book } | null> {
  const book = await catalogRepo.getBookByIdOrSlug(db, idOrSlug, userId);
  // A release stores no manifest: the reader's file route makes one for each viewer.
  const epubUrl =
    book?.epubUrl ?? (book?.sourceType === "release" ? `reader/${book.slug}/manifest.json` : null);
  const access = book && epubUrl ? await bookAccess(db, userId, book) : null;
  if (!book || !epubUrl || !access) return null;
  const [userBook, shareableClubs] = userId
    ? await Promise.all([
        libraryRepo.getUserBook(db, userId, book.id),
        readerSocial.shareableClubsForBook(db, userId, book.id),
      ])
    : [null, []];
  const place = (userBook?.progress as W.Locator | null | undefined) ?? null;
  const asked =
    chapterId && mayOpenChapter(access, chapterId)
      ? (await listChapters(db, book.id)).find((c) => c.id === chapterId && c.href)
      : undefined;
  return {
    row: book,
    page: {
      book: {
        id: book.id,
        slug: book.slug,
        title: book.title,
        author: book.author,
        epubUrl,
        language: book.language,
      },
      initialLocator:
        asked?.href && place?.href !== asked.href ? startOf(asked.href, asked.fragment) : place,
      shareableClubs,
    },
  };
}
