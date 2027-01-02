// Book clubs in their /api/v1 wire shape. Without a place in it a club shows its name, about, leader, member count and what it is
// reading, and nothing else: no talk, polls or people. A link-only club is "not found" without its code.
import { CLUB_MEMBER_CAN } from "@foxing/types";
import type * as W from "@foxing/types";
import { type AffiliateConfig, buyLinks } from "../config/affiliate";
import type { Db } from "../db";
import {
  RESTORE_DAYS,
  closedClubs,
  clubReads,
  clubsOf,
  isBookClub,
  readsOfClubs,
} from "../domain/book-clubs";
import { sells } from "../domain/checkout";
import { canModerate, isActiveMember } from "../domain/membership";
import { knownZone } from "../domain/push";
import { dayOf } from "../domain/read-schedule";
import { readThreads } from "../domain/read-talk";
import { findClubs, type FindQuery } from "../repositories/club-finder";
import * as clubsRepo from "../repositories/clubs";
import * as paymentsRepo from "../repositories/payments";
import { getProfileSummaries } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import { readMeetings, readPolls } from "./clubs";
import { forYou } from "./finding";
import { booksOf, readCards, withSeats } from "./reads";
import { mySeat, readPeople } from "./seats";
import { DAY_MS } from "../time";

type Row = clubsRepo.Club;

async function cards(db: Db, rows: Row[]): Promise<W.BookClubCard[]> {
  const [members, leaders, ofClubs] = await Promise.all([
    clubsRepo.countActiveMembersFor(
      db,
      rows.map((r) => r.id),
    ),
    getProfileSummaries(
      db,
      rows.map((r) => r.creatorId),
    ),
    readsOfClubs(
      db,
      rows.map((r) => r.id),
    ),
  ]);
  const reading = new Map(
    (
      await readCards(
        db,
        ofClubs.flatMap((c) => c.reading),
      )
    ).map((card) => [card.id, card]),
  );
  return rows.map((r, i) => {
    const memberCount = members.get(r.id) ?? 0;
    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      about: r.description,
      coverUrl: r.coverUrl,
      visibility: r.visibility as W.BookClubCard["visibility"],
      memberApproval: r.memberApproval,
      leader: leaders.get(r.creatorId) ?? null,
      memberCount,
      canJoin: r.maxMembers == null || memberCount < r.maxMembers,
      full: r.maxMembers != null && memberCount >= r.maxMembers,
      goalBooks: r.goalBooks,
      adultsOnly: r.adultsOnly,
      memberCan: r.memberCan
        ? CLUB_MEMBER_CAN.filter((can) => r.memberCan?.includes(can))
        : [...CLUB_MEMBER_CAN],
      genres: r.genreTags ?? [],
      price:
        r.priceCents && r.currency && r.priceKind
          ? {
              cents: r.priceCents,
              currency: r.currency,
              kind: r.priceKind as W.ReadPrice["kind"],
            }
          : null,
      reading: ofClubs[i].reading.flatMap((read) => reading.get(read.id) ?? []),
      isVerified: r.isVerified,
      websiteUrl: r.isVerified ? r.websiteUrl : null,
      shopUrl: r.isVerified ? r.shopUrl : null,
    };
  });
}

/** A club is listed once a second person is in it; until then its own address and its invitation are the ways in. */
const LISTED_FROM = 2;

/** GET /clubs: public clubs with company in them, the one talked in most lately first, narrowed by words or a genre. */
export async function listedBookClubs(db: Db, query: FindQuery = {}): Promise<W.BookClubCard[]> {
  const found = await cards(db, await findClubs(db, query));
  return found.filter((club) => club.memberCount >= LISTED_FROM);
}

/** GET /clubs/for-you: clubs reading a book on the reader's shelf, and clubs the people they follow are in. */
export function clubsForYou(db: Db, userId: string): Promise<W.ForYou<W.BookClubCard>> {
  return forYou(
    db,
    userId,
    "club",
    (rows) => cards(db, rows),
    (club, bookIds) => club.reading.some((r) => !!r.book && bookIds.has(r.book.id)),
  );
}

/** GET /clubs/mine: the clubs a person is in or waiting on. */
export async function myBookClubs(db: Db, userId: string): Promise<W.MyBookClubCard[]> {
  const rows = await clubsOf(db, userId);
  return withSeats(
    rows,
    await cards(
      db,
      rows.map((r) => r.read),
    ),
  );
}

/** GET /clubs/closed: the clubs a leader closed and can still bring back. */
export async function closedBookClubs(db: Db, userId: string): Promise<W.ClosedClub[]> {
  return (await closedClubs(db, userId)).map((c) => ({
    id: c.id,
    name: c.name,
    restoreBy: (c.deletedAt?.getTime() ?? 0) + RESTORE_DAYS * DAY_MS,
  }));
}

/** The reader's own clubs: those they are in, and those they closed. */
export async function ownBookClubs(db: Db, userId: string) {
  const [mine, closed] = await Promise.all([myBookClubs(db, userId), closedBookClubs(db, userId)]);
  return { mine, closed };
}

/** One club's card, for the routes that answer with the club they changed. */
export async function bookClubCard(db: Db, club: Row): Promise<W.BookClubCard> {
  return (await cards(db, [club]))[0];
}

/** Where to get each book the club is reading, one entry a book. */
async function getTheBook(
  db: Db,
  reading: W.ReadCard[],
  affiliate?: AffiliateConfig,
): Promise<W.ClubBookLinks[]> {
  const rows = await booksOf(
    db,
    reading.map((r) => ({ currentBookId: r.book?.id ?? null })),
  );
  return [...rows.values()].map((b) => ({
    bookId: b.id,
    title: b.title,
    links: buyLinks(b, affiliate),
  }));
}

/** The leaders' file of what the club has read and is reading, oldest first. */
export async function clubBooksFile(db: Db, club: Row) {
  const reads = await clubReads(db, club.id);
  const rows = [...reads.reading, ...reads.before].sort(
    (a, b) => (a.publishedAt?.getTime() ?? 0) - (b.publishedAt?.getTime() ?? 0),
  );
  const found = await booksOf(db, rows);
  const reading = new Set(reads.reading.map((r) => r.id));
  return rows.map((r) => {
    const book = found.get(r.currentBookId ?? "");
    return {
      title: book?.title ?? r.name,
      author: book?.author ?? "",
      started: r.startsOn ?? (r.publishedAt ? dayOf(r.publishedAt, knownZone(club.timezone)) : ""),
      status: reading.has(r.id) ? "reading" : "finished",
    };
  });
}

/**
 * Where a row's page is, for the web's addresses: a book club's at /clubs/:slug, a read's at /reads/:slug, a writer's at
 * /writers/:username (their `slug` here). Each page asks this
 * only when its own view found nothing, and sends the visitor to the other. A row the visitor could not find on their own (link-only
 * and they are not in it, a draft, a book's forum) answers like one that is not there, so the redirect tells nobody it exists.
 */
export async function pageKind(
  db: Db,
  idOrSlug: string,
  viewerId: string,
): Promise<{ kind: "club" | "read" | "writer"; slug: string } | null> {
  const row = await clubsRepo.getClubByIdOrSlug(db, idOrSlug);
  if (!row || row.isForum) return null;
  const listed = row.visibility === "public" && !!row.publishedAt;
  if (!listed && !(await clubsRepo.getMembership(db, row.id, viewerId))) return null;
  if (row.isWriter) {
    const username = (await getProfileSummaries(db, [row.creatorId])).get(row.creatorId)?.username;
    return username ? { kind: "writer", slug: username } : null;
  }
  return { kind: isBookClub(row) ? "club" : "read", slug: row.slug ?? row.id };
}

/** GET /clubs/:idOrSlug. Null is "not found": no such club, a row that is a read, or a link-only club without its code. */
export async function bookClubPage(
  db: Db,
  idOrSlug: string,
  viewerId: string | null,
  opts: { code?: string; affiliate?: AffiliateConfig; isAdmin?: (email: string) => boolean } = {},
): Promise<W.BookClubPage | null> {
  const club = await clubsRepo.getClubByIdOrSlug(db, idOrSlug);
  if (!club || !isBookClub(club)) return null;
  const seat = viewerId ? await clubsRepo.getMembership(db, club.id, viewerId) : null;
  const card = await bookClubCard(db, club);
  const links = await getTheBook(db, card.reading, opts.affiliate);

  if (!seat || !viewerId || !isActiveMember(seat.status)) {
    const known = !!seat && seat.status !== "banned" && seat.status !== "left";
    if (club.visibility === "private" && !known && opts.code !== club.joinCode) return null;
    return {
      view: "public",
      club: card,
      seat: seat ? await mySeat(db, seat) : null,
      getTheBook: links,
    };
  }

  const leads = canModerate(seat.role as W.SeatRole);
  const [reads, people, threads, polls, meetings, statuses] = await Promise.all([
    clubReads(db, club.id),
    readPeople(db, club, seat, {}),
    readThreads(db, viewerId, club.id),
    clubsRepo.listPolls(db, club.id).then((rows) => readPolls(db, rows, viewerId)),
    clubsRepo.listMeetings(db, club.id).then((rows) => readMeetings(db, rows, viewerId)),
    leads ? readsRepo.countByStatus(db, club.id) : null,
  ]);
  return {
    view: "member",
    club: card,
    takesMoney:
      sells(club) &&
      (await paymentsRepo.paysTo(db, club.creatorId, opts.isAdmin ?? (() => false))) !== null,
    seat: await mySeat(db, seat),
    getTheBook: links,
    readBefore: await readCards(db, reads.before),
    people,
    ...threads,
    polls,
    meetings,
    leading: statuses && {
      rules: club.rules,
      welcome: club.welcome,
      joinQuestions: club.joinQuestions ?? [],
      joinCode: club.joinCode,
      waiting: (statuses.get("requested") ?? 0) + (statuses.get("waitlisted") ?? 0),
      websiteUrl: club.websiteUrl,
      shopUrl: club.shopUrl,
      drafts: await readCards(db, reads.drafts),
    },
  };
}
