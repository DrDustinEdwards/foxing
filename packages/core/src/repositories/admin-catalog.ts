import { type Db, likeContains } from "../db";
import {
  bookAiCache,
  bookOfTheMonth,
  books,
  clubs,
  externalBookClubPicks,
  externalBookClubs,
} from "../schema";
import { slugify } from "@drdustinedwards/site-helpers/slug";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { visibleTo } from "./catalog/books";
import { clubKind } from "./clubs";
import {
  auditCatalog,
  summarize,
  type CatalogCheck,
  type HealthBook,
} from "../domain/catalog-health";

/** The books an admin runs: a reader's upload is not Foxing's to list, check or edit. */
const inCatalog = visibleTo(books.id, null);

export type AdminBookRow = {
  id: string;
  title: string;
  author: string;
  slug: string;
  sourceType: string;
  isStaffPick: boolean;
  publicationYear: number | null;
  yearLabel: string | null;
  publisher: string | null;
  description: string | null;
};

export async function listBooksAdmin(
  db: Db,
  opts: { q?: string; limit?: number; offset?: number } = {},
): Promise<AdminBookRow[]> {
  const limit = Math.min(opts.limit ?? 50, 100);
  const q = opts.q?.trim();
  return db
    .select({
      id: books.id,
      title: books.title,
      author: books.author,
      slug: books.slug,
      sourceType: books.sourceType,
      isStaffPick: books.isStaffPick,
      publicationYear: books.publicationYear,
      yearLabel: books.yearLabel,
      publisher: books.publisher,
      description: books.description,
    })
    .from(books)
    .where(
      and(
        inCatalog,
        q ? or(likeContains(books.title, q), likeContains(books.author, q)) : undefined,
      ),
    )
    .orderBy(desc(books.updatedAt))
    .limit(limit)
    .offset(opts.offset ?? 0);
}

export type CatalogHealth = {
  checkedBooks: number;
  checks: ReturnType<typeof summarize>;
  publishedWithoutBook: { botm: number; picks: number };
  findings: ReturnType<typeof auditCatalog>;
};

export async function getCatalogHealth(
  db: Db,
  opts: { coverOrigin: string; only?: CatalogCheck; skipAiText?: boolean },
): Promise<CatalogHealth> {
  const rows: HealthBook[] = await db
    .select({
      id: books.id,
      title: books.title,
      author: books.author,
      slug: books.slug,
      sourceType: books.sourceType,
      coverUrl: books.coverUrl,
      description: books.description,
      epubUrl: books.epubUrl,
      isbn: books.isbn,
      isbn13: books.isbn13,
      publicationYear: books.publicationYear,
      subjects: books.subjects,
      gutenbergId: books.gutenbergId,
      amazonUrl: books.amazonUrl,
      bookshopUrl: books.bookshopUrl,
    })
    .from(books)
    .where(inCatalog);
  // The generated texts are the large rows, and only the description check reads them.
  const generated =
    opts.skipAiText || (opts.only && opts.only !== "missing_description")
      ? []
      : await db
          .select({ bookId: bookAiCache.bookId, content: bookAiCache.content })
          .from(bookAiCache)
          .where(eq(bookAiCache.action, "book_description"));
  const aiText = new Map(
    generated.flatMap((g) =>
      typeof g.content === "string" ? [[g.bookId, g.content] as const] : [],
    ),
  );
  for (const row of rows) row.aiDescription = aiText.get(row.id) ?? null;
  const [botm] = await db
    .select({ n: sql<number>`count(*)` })
    .from(bookOfTheMonth)
    .where(and(eq(bookOfTheMonth.isPublished, true), isNull(bookOfTheMonth.bookId)));
  const [picks] = await db
    .select({ n: sql<number>`count(*)` })
    .from(externalBookClubPicks)
    .where(and(eq(externalBookClubPicks.isPublished, true), isNull(externalBookClubPicks.bookId)));
  const all = auditCatalog(rows, opts.coverOrigin);
  return {
    checkedBooks: rows.length,
    checks: summarize(all),
    publishedWithoutBook: { botm: botm?.n ?? 0, picks: picks?.n ?? 0 },
    findings: opts.only ? all.filter((f) => f.check === opts.only) : all,
  };
}

/** The title of a writer's release, or null when the id names no release. */
export async function releaseTitleAdmin(db: Db, id: string): Promise<string | null> {
  const [row] = await db
    .select({ title: books.title })
    .from(books)
    .where(and(eq(books.id, id), eq(books.sourceType, "release")));
  return row?.title ?? null;
}

export type BookMetaPatch = {
  title?: string;
  author?: string;
  description?: string | null;
  publicationYear?: number | null;
  publisher?: string | null;
  coverUrl?: string;
  subjects?: string[] | null;
};

/** Whether the statement matched a row, so an unknown id is a 404 rather than a silent success. By RETURNING, not meta.changes, which
 * triggers inflate. */
const changed = async (rows: Promise<{ id: string }[]>) => (await rows).length > 0;

export async function updateBookAdmin(db: Db, id: string, patch: BookMetaPatch): Promise<boolean> {
  return changed(
    db
      .update(books)
      // A hand-set year replaces the label that described the old one.
      .set({
        ...patch,
        ...(patch.publicationYear === undefined ? {} : { yearLabel: null }),
        updatedAt: new Date(),
      })
      .where(and(eq(books.id, id), inCatalog))
      .returning({ id: books.id }),
  );
}

/** `note` left out keeps the one stored; null clears it. */
export async function setBookStaffPick(
  db: Db,
  id: string,
  on: boolean,
  note?: string | null,
): Promise<boolean> {
  return changed(
    db
      .update(books)
      .set({ isStaffPick: on, staffPickNote: note, updatedAt: new Date() })
      .where(and(eq(books.id, id), inCatalog))
      .returning({ id: books.id }),
  );
}

export type AdminBotmRow = typeof bookOfTheMonth.$inferSelect & {
  bookTitle: string | null;
  bookAuthor: string | null;
};

/** Every entry, or one page of them. */
export async function listBotmAdmin(
  db: Db,
  page: { limit?: number; offset?: number } = {},
): Promise<AdminBotmRow[]> {
  const rows = await db
    .select({
      row: bookOfTheMonth,
      bookTitle: books.title,
      bookAuthor: books.author,
    })
    .from(bookOfTheMonth)
    .leftJoin(books, eq(bookOfTheMonth.bookId, books.id))
    .orderBy(desc(bookOfTheMonth.year), desc(bookOfTheMonth.month), bookOfTheMonth.id)
    .limit(page.limit ?? -1)
    .offset(page.offset ?? 0);
  return rows.map((r) => ({ ...r.row, bookTitle: r.bookTitle, bookAuthor: r.bookAuthor }));
}

/** The pick a month already has. */
export async function botmIn(
  db: Db,
  { year, month }: { year: number; month: number },
): Promise<string | null> {
  const [row] = await db
    .select({ id: bookOfTheMonth.id })
    .from(bookOfTheMonth)
    .where(and(eq(bookOfTheMonth.year, year), eq(bookOfTheMonth.month, month)))
    .limit(1);
  return row?.id ?? null;
}

export async function getBotm(db: Db, id: string) {
  const [row] = await db.select().from(bookOfTheMonth).where(eq(bookOfTheMonth.id, id)).limit(1);
  return row ?? null;
}

export type BotmInput = {
  bookId?: string | null;
  year: number;
  month: number;
  category?: string | null;
  curatorNote?: string | null;
  amazonUrl?: string | null;
  bookshopUrl?: string | null;
  isPublished?: boolean;
};

/** Null when the month already has a pick. */
export async function createBotm(db: Db, input: BotmInput): Promise<string | null> {
  const [row] = await db
    .insert(bookOfTheMonth)
    .values({ ...input, isPublished: input.isPublished ?? false })
    .onConflictDoNothing()
    .returning({ id: bookOfTheMonth.id });
  return row?.id ?? null;
}

export async function updateBotm(db: Db, id: string, input: Partial<BotmInput>): Promise<boolean> {
  return changed(
    db
      .update(bookOfTheMonth)
      .set(input)
      .where(eq(bookOfTheMonth.id, id))
      .returning({ id: bookOfTheMonth.id }),
  );
}

export async function setBotmPublished(db: Db, id: string, on: boolean): Promise<boolean> {
  return changed(
    db
      .update(bookOfTheMonth)
      .set({ isPublished: on })
      .where(eq(bookOfTheMonth.id, id))
      .returning({ id: bookOfTheMonth.id }),
  );
}

export async function deleteBotm(db: Db, id: string): Promise<boolean> {
  return changed(
    db.delete(bookOfTheMonth).where(eq(bookOfTheMonth.id, id)).returning({ id: bookOfTheMonth.id }),
  );
}

export async function listPickClubsAdmin(db: Db) {
  return db.select().from(externalBookClubs).orderBy(externalBookClubs.sortOrder);
}

export type AdminPickRow = typeof externalBookClubPicks.$inferSelect & {
  clubName: string | null;
  bookTitle: string | null;
};

export async function listPicksAdmin(
  db: Db,
  clubId?: string,
  page: { limit?: number; offset?: number } = {},
): Promise<AdminPickRow[]> {
  const rows = await db
    .select({
      row: externalBookClubPicks,
      clubName: externalBookClubs.name,
      bookTitle: books.title,
    })
    .from(externalBookClubPicks)
    .leftJoin(externalBookClubs, eq(externalBookClubPicks.clubId, externalBookClubs.id))
    .leftJoin(books, eq(externalBookClubPicks.bookId, books.id))
    .where(clubId ? eq(externalBookClubPicks.clubId, clubId) : undefined)
    .orderBy(
      desc(externalBookClubPicks.pickYear),
      desc(externalBookClubPicks.pickMonth),
      externalBookClubPicks.id,
    )
    .limit(page.limit ?? 200)
    .offset(page.offset ?? 0);
  return rows.map((r) => ({ ...r.row, clubName: r.clubName, bookTitle: r.bookTitle }));
}

export async function setPickPublished(db: Db, id: string, on: boolean): Promise<boolean> {
  return changed(
    db
      .update(externalBookClubPicks)
      .set({ isPublished: on, updatedAt: new Date() })
      .where(eq(externalBookClubPicks.id, id))
      .returning({ id: externalBookClubPicks.id }),
  );
}

export async function updatePick(
  db: Db,
  id: string,
  patch: { notes?: string | null; curatorQuote?: string | null; category?: string | null },
): Promise<boolean> {
  return changed(
    db
      .update(externalBookClubPicks)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(externalBookClubPicks.id, id))
      .returning({ id: externalBookClubPicks.id }),
  );
}

/**
 * A curator's pick found on the web, for a month that has none yet: it waits unpublished on the admin picks page. The book is the
 * catalog's or a listing with the same title and author's last name, else a new listing. False when the month has a pick.
 */
export async function addFoundPick(
  db: Db,
  pick: {
    clubId: string;
    month: number;
    year: number;
    title: string;
    author: string;
    notes: string;
  },
): Promise<boolean> {
  const [exists] = await db
    .select({ id: externalBookClubPicks.id })
    .from(externalBookClubPicks)
    .where(
      and(
        eq(externalBookClubPicks.clubId, pick.clubId),
        eq(externalBookClubPicks.pickMonth, pick.month),
        eq(externalBookClubPicks.pickYear, pick.year),
      ),
    )
    .limit(1);
  if (exists) return false;
  const lastName = pick.author.split(",")[0].split(" ").pop() ?? "";
  let [book] = await db
    .select({ id: books.id })
    .from(books)
    .where(
      and(
        sql`lower(${books.title}) = lower(${pick.title})`,
        sql`instr(lower(${books.author}), ${lastName.toLowerCase()}) > 0`,
        inArray(books.sourceType, ["catalog", "community"]),
      ),
    )
    .limit(1);
  if (!book) {
    const slug = `${slugify(pick.title, { max: 60 })}-${slugify(lastName)}`;
    const add = (slug: string) =>
      db
        .insert(books)
        .values({
          title: pick.title,
          author: pick.author,
          authorSlug: slugify(pick.author),
          slug,
          source: "community",
          sourceType: "community",
          language: "en",
        })
        .onConflictDoNothing({ target: books.slug })
        .returning({ id: books.id });
    // Another book may own the address: this one then gets its own.
    [book] = await add(slug);
    if (!book) [book] = await add(`${slug}-${nanoid(8).toLowerCase()}`);
  }
  return changed(
    db
      .insert(externalBookClubPicks)
      .values({
        clubId: pick.clubId,
        bookId: book.id,
        pickMonth: pick.month,
        pickYear: pick.year,
        notes: pick.notes,
        isPublished: false,
      })
      .onConflictDoNothing()
      .returning({ id: externalBookClubPicks.id }),
  );
}

/** Picked books with no cover, the newest pick first. */
export async function picksWithoutCover(db: Db, limit: number) {
  return db
    .select({ id: books.id, title: books.title, author: books.author, slug: books.slug })
    .from(externalBookClubPicks)
    .innerJoin(books, eq(books.id, externalBookClubPicks.bookId))
    .where(isNull(books.coverUrl))
    .groupBy(books.id)
    .orderBy(desc(sql`max(${externalBookClubPicks.createdAt})`))
    .limit(limit);
}

export type AdminClubRow = {
  id: string;
  name: string;
  slug: string | null;
  kind: "club" | "read";
  visibility: string;
  isVerified: boolean;
  createdAt: Date;
};

/** What an admin lists and deletes: a club or a read. A writer's page goes with its writer's account, and a book's forum with its book. */
const clubOrRead = and(eq(clubs.isWriter, false), eq(clubs.isForum, false));

export async function clubNameAdmin(db: Db, id: string): Promise<string | null> {
  const [row] = await db
    .select({ name: clubs.name })
    .from(clubs)
    .where(and(eq(clubs.id, id), clubOrRead));
  return row?.name ?? null;
}

export async function listClubsAdmin(
  db: Db,
  opts: { q?: string; limit?: number; offset?: number } = {},
): Promise<AdminClubRow[]> {
  const limit = Math.min(opts.limit ?? 50, 100);
  const q = opts.q?.trim();
  return db
    .select({
      id: clubs.id,
      name: clubs.name,
      slug: clubs.slug,
      kind: clubKind,
      visibility: clubs.visibility,
      isVerified: clubs.isVerified,
      createdAt: clubs.createdAt,
    })
    .from(clubs)
    .where(and(clubOrRead, q ? likeContains(clubs.name, q) : undefined))
    .orderBy(desc(clubs.createdAt))
    .limit(limit)
    .offset(opts.offset ?? 0);
}

export async function setClubVerified(
  db: Db,
  id: string,
  on: boolean,
  adminId: string,
): Promise<boolean> {
  return changed(
    db
      .update(clubs)
      .set({
        isVerified: on,
        verifiedAt: on ? new Date() : null,
        verifiedBy: on ? adminId : null,
        updatedAt: new Date(),
      })
      .where(eq(clubs.id, id))
      .returning({ id: clubs.id }),
  );
}
