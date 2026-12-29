// Writers' pages in their wire shape: one page, the lists of new and rising releases, the writer's own settings, and what the reader
// offers at the end of a chapter.
import type * as W from "@foxing/types";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "../db";
import { bookAccess } from "../domain/read-gate";
import { bookRef } from "../domain/release-books";
import { allChaptersReady, isOnPage, openTo, pageChapters, pageFor } from "../domain/writer-page";
import { writerRow } from "../domain/writers";
import { ownsBook } from "../repositories/bought";
import * as clubsRepo from "../repositories/clubs";
import { listOrdersForUser } from "../repositories/orders";
import { paysTo } from "../repositories/payments";
import {
  getProfileById,
  getProfileByUsername,
  getProfileSummaries,
} from "../repositories/profiles";
import { blockedPair, notBlocked } from "../repositories/safety";
import { countFollowers } from "../repositories/social";
import {
  bookChapters,
  books,
  clubs,
  follows,
  profiles,
  readChapters,
  readerChapters,
  writerRecommendations,
} from "../schema";
import { pageKind } from "./book-clubs";
import { readCards } from "./reads";
import { mySeat } from "./seats";
import { ms } from "./wire";
import { DAY_MS } from "../time";

type Book = typeof books.$inferSelect;

const LISTED = 24;
const RISING_DAYS = 14;

const seatPrice = (cents: number | null, kind: W.ReadPrice["kind"]): W.ReadPrice | null =>
  cents ? { cents, currency: "usd", kind } : null;

async function recommendsOf(db: Db, writerId: string, viewerId: string | null) {
  const rows = await db
    .select({ id: clubs.creatorId, about: clubs.description })
    .from(writerRecommendations)
    .innerJoin(
      clubs,
      and(eq(clubs.creatorId, writerRecommendations.recommendedId), eq(clubs.isWriter, true)),
    )
    .where(
      and(
        eq(writerRecommendations.writerId, writerId),
        eq(clubs.visibility, "public"),
        notBlocked(db, viewerId, clubs.creatorId),
      ),
    )
    .orderBy(asc(writerRecommendations.position));
  const people = await getProfileSummaries(
    db,
    rows.map((r) => r.id),
  );
  return rows.flatMap((r): W.WriterRef[] => {
    const person = people.get(r.id);
    return person ? [{ ...person, about: r.about }] : [];
  });
}

async function followOf(db: Db, viewerId: string | null, writerId: string) {
  if (!viewerId) return null;
  const [row] = await db
    .select({ shareEmail: follows.shareEmail })
    .from(follows)
    .where(and(eq(follows.followerId, viewerId), eq(follows.followingId, writerId)));
  return row ?? null;
}

/** GET /writers/:username. Null is "not found": no page, a closed one to anyone but its members, or a block between the two. */
export async function writerPage(
  db: Db,
  username: string,
  viewerId: string | null,
  isAdmin: (email: string) => boolean,
  now = new Date(),
): Promise<W.WriterPage | null> {
  const profile = await getProfileByUsername(db, username);
  const viewer = profile && (await pageFor(db, profile.id, viewerId));
  if (!viewer) return null;
  const { page } = viewer;
  const isOwner = viewerId === profile.id;
  if (page.visibility !== "public" && !viewer.member && !isOwner) return null;
  // A member keeps their page across a block: it holds the only control that stops their payments.
  if (viewerId && !isOwner && !viewer.member && (await blockedPair(db, viewerId, profile.id)))
    return null;

  const releases = await db
    .select()
    .from(books)
    .where(and(eq(books.addedBy, profile.id), eq(books.sourceType, "release")))
    .orderBy(desc(books.createdAt));
  const onPage = releases.filter(isOnPage);
  const finished = new Set<string>();
  for (const b of onPage) if (await allChaptersReady(db, b.id)) finished.add(b.id);
  const [chapters, reads, recommends, follow, seat, me, pays, orders] = await Promise.all([
    pageChapters(db, page.id, onPage),
    db
      .select()
      .from(clubs)
      .where(
        and(
          eq(clubs.creatorId, profile.id),
          eq(clubs.visibility, "public"),
          isNotNull(clubs.publishedAt),
          isNull(clubs.cancelledAt),
          isNull(clubs.clubId),
          eq(clubs.isWriter, false),
          inArray(
            clubs.currentBookId,
            db
              .select({ id: books.id })
              .from(books)
              .where(and(eq(books.addedBy, profile.id), eq(books.sourceType, "release"))),
          ),
        ),
      )
      .orderBy(desc(clubs.createdAt))
      .then((rows) => readCards(db, rows, now.getTime())),
    recommendsOf(db, profile.id, viewerId),
    followOf(db, viewerId, profile.id),
    viewerId ? clubsRepo.getMembership(db, page.id, viewerId) : null,
    viewerId ? getProfileById(db, viewerId) : null,
    paysTo(db, profile.id, isAdmin),
    viewerId ? listOrdersForUser(db, viewerId) : [],
  ]);
  const bought = new Set(
    orders.flatMap((o) => (o.status === "paid" || o.status === "disputed" ? (o.bookId ?? []) : [])),
  );
  // A page for adults tells nobody else what is on it: its name and the step to say so are all they get.
  const shut = page.adultsOnly && !isOwner && !me?.adultConfirmedAt;
  return {
    id: page.id,
    writer: {
      id: profile.id,
      username: profile.username,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
    },
    about: shut ? null : page.description,
    adultsOnly: page.adultsOnly,
    isOpen: page.visibility === "public",
    price: seatPrice(page.priceCents, "monthly"),
    takesSupport: !!pays && seat?.status !== "banned",
    books: (shut ? [] : onPage).map((b) => ({
      book: bookRef(b),
      description: b.description,
      freeChapters: b.freeChapters ?? 0,
      freeAfterDays: b.freeAfterDays,
      openToClubs: b.openToClubs,
      price: pays && finished.has(b.id) ? seatPrice(b.priceCents, "once") : null,
      isBought: bought.has(b.id),
      chapters: (chapters.get(b.id) ?? [])
        .filter((c) => c.opensAt)
        .map((c) => ({
          chapterId: c.chapterId,
          title: c.title,
          opensAt: ms(c.membersAt ?? c.opensAt),
          freeAt: ms(c.freeAt),
          isOpen: isOwner || (bought.has(b.id) && c.isReady) || openTo(c, viewer, now),
        })),
    })),
    reads: shut ? [] : reads.filter((r) => r.canJoin),
    recommends,
    viewer: {
      isOwner,
      isFollowing: !!follow,
      sharesEmail: !!follow?.shareEmail,
      adult: !!me?.adultConfirmedAt,
      seat: seat && !isOwner ? await mySeat(db, seat) : null,
    },
  };
}

/**
 * GET /writers: releases with a chapter open on an open page, newest first, and the rising ones. Each release is listed once, by when
 * its first chapter opened, so a new writer is not pushed down by whoever posts most. A page for adults is listed only to a reader who
 * has confirmed they are one.
 */
export async function writersIndex(
  db: Db,
  viewerId: string | null,
  now = new Date(),
): Promise<W.WritersIndex> {
  const adult = !!viewerId && !!(await getProfileById(db, viewerId))?.adultConfirmedAt;
  const since = now.getTime() - RISING_DAYS * DAY_MS;
  const openedAt = sql<number>`max(${readChapters.opensAt}, coalesce(${bookChapters.readyAt}, 0))`;
  const first = sql<number>`min(${openedAt})`;
  const score = sql<number>`(SELECT count(DISTINCT rc.user_id) FROM ${readerChapters} rc WHERE rc.book_id = ${books.id}
      AND rc.finished_at >= ${since} AND rc.user_id <> ${books.addedBy})
    + (SELECT count(*) FROM ${follows} f WHERE f.following_id = ${books.addedBy} AND f.created_at >= ${since})`;
  const listed = (order: "newest" | "rising") =>
    db
      .select({ book: books, first, last: sql<number>`max(${openedAt})`, score })
      .from(books)
      .innerJoin(clubs, and(eq(clubs.creatorId, books.addedBy), eq(clubs.isWriter, true)))
      .innerJoin(readChapters, eq(readChapters.clubId, clubs.id))
      .innerJoin(
        bookChapters,
        and(eq(bookChapters.id, readChapters.chapterId), eq(bookChapters.bookId, books.id)),
      )
      .where(
        and(
          isNotNull(books.freeChapters),
          isNull(books.withdrawnAt),
          eq(clubs.visibility, "public"),
          isNull(clubs.cancelledAt),
          adult ? undefined : eq(clubs.adultsOnly, false),
          eq(bookChapters.status, "ready"),
          lte(readChapters.opensAt, now),
          order === "rising" ? gt(score, 0) : undefined,
          notBlocked(db, viewerId, clubs.creatorId),
        ),
      )
      .groupBy(books.id)
      .orderBy(...(order === "rising" ? [desc(score), desc(first)] : [desc(first)]))
      .limit(LISTED);
  const [newest, rising] = await Promise.all([listed("newest"), listed("rising")]);
  const people = await getProfileSummaries(
    db,
    [...newest, ...rising].flatMap((r) => r.book.addedBy ?? []),
  );
  const cards = (rows: typeof newest) =>
    rows.flatMap((r): W.WriterRelease[] => {
      const writer = people.get(r.book.addedBy ?? "");
      return writer
        ? [
            {
              book: bookRef(r.book),
              writer,
              description: r.book.description,
              firstOpenedAt: Number(r.first),
              lastOpenedAt: Number(r.last),
            },
          ]
        : [];
    });
  return { newest: cards(newest), rising: cards(rising) };
}

/** GET /writers/me. */
export async function myWriterPage(db: Db, userId: string): Promise<W.MyWriterPage> {
  const page = await writerRow(db, userId);
  if (!page) return { page: null, recommends: [] };
  const [seated, followers, recommends] = await Promise.all([
    clubsRepo.countActiveMembers(db, page.id),
    countFollowers(db, userId),
    recommendsOf(db, userId, null),
  ]);
  return {
    page: {
      id: page.id,
      about: page.description,
      adultsOnly: page.adultsOnly,
      isOpen: page.visibility === "public",
      price: seatPrice(page.priceCents, "monthly"),
      members: Math.max(0, seated - 1), // the writer's own seat is not a member's
      followers,
    },
    recommends,
  };
}

/** For the reader, at the end of a chapter. Null for any book but a release on an open page, and for its own writer. */
export async function afterChapter(
  db: Db,
  viewerId: string | null,
  book: Pick<
    Book,
    "id" | "addedBy" | "freeChapters" | "freeAfterDays" | "withdrawnAt" | "priceCents"
  >,
  isAdmin: (email: string) => boolean,
): Promise<W.AfterChapter | null> {
  if (!book.addedBy || !isOnPage(book) || viewerId === book.addedBy) return null;
  const viewer = await pageFor(db, book.addedBy, viewerId);
  if (viewer?.page.visibility !== "public") return null;
  if (viewerId && !viewer.member && (await blockedPair(db, viewerId, book.addedBy))) return null;
  const [people, follow, owned, recommends] = await Promise.all([
    getProfileSummaries(db, [book.addedBy]),
    followOf(db, viewerId, book.addedBy),
    !!viewerId && ownsBook(db, book.id, viewerId),
    recommendsOf(db, book.addedBy, viewerId),
  ]);
  const writer = people.get(book.addedBy);
  if (!writer) return null;
  return {
    writer,
    isFollowing: !!follow,
    isMember: viewer.member,
    hasMembership: !!viewer.page.priceCents,
    canBuy:
      !!book.priceCents &&
      !owned &&
      !!(await paysTo(db, book.addedBy, isAdmin)) &&
      (await allChaptersReady(db, book.id)),
    recommends,
  };
}

/** The book of a chapter on a writer's page, for the links that name it by the page's row. Null when `pageId` is not a writer's page. */
async function writerChapterBook(db: Db, pageId: string, chapterId: string) {
  const [at] = await db
    .select({ book: books })
    .from(readChapters)
    .innerJoin(clubs, and(eq(clubs.id, readChapters.clubId), eq(clubs.isWriter, true)))
    .innerJoin(bookChapters, eq(bookChapters.id, readChapters.chapterId))
    .innerJoin(books, eq(books.id, bookChapters.bookId))
    .where(and(eq(readChapters.clubId, pageId), eq(readChapters.chapterId, chapterId)));
  return at?.book ?? null;
}

export async function writerChapterPath(db: Db, pageId: string, chapterId: string) {
  const at = await writerChapterBook(db, pageId, chapterId);
  return at ? `/read/${at.slug}?chapter=${chapterId}` : null;
}

/**
 * GET /writers/at/:pageId. Null is "not found": no writer's page, or one this viewer could not find on their own. A chapter that is not
 * open to them leads to the page, which says when it is.
 */
export async function writerAt(
  db: Db,
  pageId: string,
  viewerId: string,
  chapterId?: string,
): Promise<W.WriterAt | null> {
  const at = await pageKind(db, pageId, viewerId);
  if (at?.kind !== "writer") return null;
  const book = chapterId ? await writerChapterBook(db, pageId, chapterId) : null;
  const open = book && (await bookAccess(db, viewerId, book));
  return {
    username: at.slug,
    bookId: open && (open === "all" || open.has(chapterId!)) ? book.id : null,
  };
}

/** For the sitemap: the open writers' pages with a release on them, but not the ones for adults. */
export async function sitemapWriters(db: Db): Promise<{ username: string; updatedAt: Date }[]> {
  const rows = await db
    .select({
      username: profiles.username,
      updatedAt: sql<number>`max(max(${books.updatedAt}), ${clubs.updatedAt})`,
    })
    .from(clubs)
    .innerJoin(profiles, eq(profiles.id, clubs.creatorId))
    .innerJoin(books, eq(books.addedBy, clubs.creatorId))
    .where(
      and(
        eq(clubs.isWriter, true),
        eq(clubs.visibility, "public"),
        eq(clubs.adultsOnly, false),
        isNull(clubs.cancelledAt),
        isNotNull(books.freeChapters),
        isNull(books.withdrawnAt),
      ),
    )
    .groupBy(profiles.username)
    .orderBy(profiles.username);
  return rows.map((r) => ({ username: r.username, updatedAt: new Date(Number(r.updatedAt)) }));
}
