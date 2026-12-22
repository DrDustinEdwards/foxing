// Book clubs in their /api/v1 wire shape. Without a place in it a club shows its name, about, leader, member count and what it is
// reading, and nothing else: no talk, polls or people. A link-only club is "not found" without its code.
import type * as W from "@foxing/types";
import type { Db } from "../db";
import { clubReads, clubsOf, isBookClub, listedClubs } from "../domain/book-clubs";
import { canModerate, isActiveMember } from "../domain/membership";
import { readThreads } from "../domain/read-talk";
import * as clubsRepo from "../repositories/clubs";
import { getProfileSummaries } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import { readMeetings, readPolls } from "./clubs";
import { readCards, withSeats } from "./reads";
import { mySeat, readPeople } from "./seats";

type Row = clubsRepo.Club;

async function cards(db: Db, rows: Row[]): Promise<W.BookClubCard[]> {
  const [members, leaders, reads] = await Promise.all([
    clubsRepo.countActiveMembersFor(
      db,
      rows.map((r) => r.id),
    ),
    getProfileSummaries(
      db,
      rows.map((r) => r.creatorId),
    ),
    Promise.all(rows.map((r) => clubReads(db, r.id).then((all) => readCards(db, all.reading)))),
  ]);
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
      price:
        r.priceCents && r.currency && r.priceKind
          ? {
              cents: r.priceCents,
              currency: r.currency,
              kind: r.priceKind as W.ReadPrice["kind"],
            }
          : null,
      reading: reads[i],
    };
  });
}

/** GET /clubs: public clubs, newest first. */
export async function listedBookClubs(db: Db): Promise<W.BookClubCard[]> {
  return cards(db, await listedClubs(db));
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

export async function bookClubsIndex(db: Db, userId: string): Promise<W.BookClubsIndex> {
  const [mine, listed] = await Promise.all([myBookClubs(db, userId), listedBookClubs(db)]);
  const mineIds = new Set(mine.map((c) => c.id));
  return { mine, discover: listed.filter((c) => !mineIds.has(c.id)) };
}

/** One club's card, for the routes that answer with the club they changed. */
export async function bookClubCard(db: Db, club: Row): Promise<W.BookClubCard> {
  return (await cards(db, [club]))[0];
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
  const row =
    (await clubsRepo.getClubById(db, idOrSlug)) ?? (await clubsRepo.getClubBySlug(db, idOrSlug));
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
  code?: string,
): Promise<W.BookClubPage | null> {
  const club =
    (await clubsRepo.getClubById(db, idOrSlug)) ?? (await clubsRepo.getClubBySlug(db, idOrSlug));
  if (!club || !isBookClub(club)) return null;
  const seat = viewerId ? await clubsRepo.getMembership(db, club.id, viewerId) : null;
  const card = await bookClubCard(db, club);

  if (!seat || !viewerId || !isActiveMember(seat.status)) {
    const known = !!seat && seat.status !== "banned" && seat.status !== "left";
    if (club.visibility === "private" && !known && code !== club.joinCode) return null;
    return { view: "public", club: card, seat: seat ? await mySeat(db, seat) : null };
  }

  const leads = canModerate(seat.role as W.SeatRole);
  const [reads, people, threads, polls, meetings, statuses] = await Promise.all([
    clubReads(db, club.id),
    readPeople(db, seat, {}),
    readThreads(db, viewerId, club.id).then((page) => page.threads),
    clubsRepo.listPolls(db, club.id).then((rows) => readPolls(db, rows, viewerId)),
    clubsRepo.listMeetings(db, club.id).then((rows) => readMeetings(db, rows, viewerId)),
    leads ? readsRepo.countByStatus(db, club.id) : null,
  ]);
  return {
    view: "member",
    club: card,
    seat: await mySeat(db, seat),
    readBefore: await readCards(db, reads.before),
    people,
    threads,
    polls,
    meetings,
    leading: statuses && {
      joinCode: club.joinCode,
      waiting: (statuses.get("requested") ?? 0) + (statuses.get("waitlisted") ?? 0),
      drafts: await readCards(db, reads.drafts),
    },
  };
}
