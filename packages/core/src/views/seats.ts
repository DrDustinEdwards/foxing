// Seats and people in their wire shape. A reader sees who else has a seat; the leaders also see who is waiting, removed or muted, and
// each person's progress. An email address goes to the leader alone, and only for a current seat whose reader ticked the box.
import type * as W from "@foxing/types";
import { decodeCursor, encodeCursor } from "@dustinedwards/site-runtime/d1";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "../db";
import { canModerate, SEATED } from "../domain/membership";
import { orderViews } from "../domain/orders";
import * as clubsRepo from "../repositories/clubs";
import * as ordersRepo from "../repositories/orders";
import { getProfileSummaries } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import { notBlocked } from "../repositories/safety";
import { clubMembers, profiles, user } from "../schema";
import { sharedProgress } from "./read-progress";
import { ms } from "./wire";

type Seat = clubsRepo.ClubMember;

const PAGE = 50;

/** A reader's own seat, with the order that pays for it and what asking for a refund now would give back. */
export async function mySeat(db: Db, seat: Seat): Promise<W.MySeat> {
  const order = await ordersRepo.getSeatOrder(db, seat.clubId, seat.userId);
  return {
    readId: seat.clubId,
    role: seat.role as W.SeatRole,
    status: seat.status as W.SeatStatus,
    joinedAt: ms(seat.joinedAt),
    ownCopy: seat.ownCopy,
    shareEmail: seat.shareEmail,
    shareEmailAt: ms(seat.shareEmailAt),
    mutedUntil: ms(seat.mutedUntil),
    notify: seat.notify as W.GroupBell,
    payBy: ms(seat.payBy),
    order: order?.kind === "seat" ? (await orderViews(db, [order], "buyer"))[0] : null,
    seesMoney: seat.seesMoney,
  };
}

async function people(db: Db, readId: string, seats: Seat[], leads: boolean, viewerId?: string) {
  const ids = seats.map((s) => s.userId);
  const [summaries, progress, shared, group] = await Promise.all([
    getProfileSummaries(db, ids),
    leads ? readsRepo.progressByPerson(db, readId, ids) : null,
    viewerId ? sharedProgress(db, readId, ids, viewerId) : null,
    leads ? clubsRepo.getClubById(db, readId) : null,
  ]);
  const questions = group?.joinQuestions ?? [];
  return seats.map((s): W.ReadPerson => ({
    userId: s.userId,
    profile: summaries.get(s.userId) ?? null,
    role: s.role as W.SeatRole,
    joinedAt: ms(s.joinedAt),
    ...(shared?.has(s.userId) && { progress: shared.get(s.userId) }),
    ...(progress && {
      leading: {
        status: s.status as W.SeatStatus,
        ownCopy: s.ownCopy,
        requestedAt: ms(s.requestedAt),
        answers: questions
          .map((question, i) => ({ question, answer: s.joinAnswers?.[i]?.trim() ?? "" }))
          .filter((a) => a.answer),
        mutedUntil: ms(s.mutedUntil),
        bannedAt: ms(s.bannedAt),
        banReason: s.banReason,
        chaptersFinished: progress.get(s.userId)?.finished ?? 0,
        lastFinishedAt: ms(progress.get(s.userId)?.last),
        seesMoney: s.seesMoney,
      },
    }),
  }));
}

/** One person as the leaders see them: what a seat action answers with. */
export async function readPerson(db: Db, seat: Seat): Promise<W.ReadPerson> {
  return (await people(db, seat.clubId, [seat], true))[0];
}

/**
 * GET /reads/:id/people, for a seat. Readers get the current seats, without anyone they blocked; leaders get every status, or the
 * one they ask for.
 */
export async function readPeople(
  db: Db,
  viewer: Seat,
  query: { status?: string; cursor?: string },
): Promise<W.ReadPeoplePage> {
  const leads = canModerate(viewer.role as W.SeatRole);
  const after = decodeCursor(query.cursor);
  // People waiting are a line: whoever asked first is first. Every other list shows the newest first.
  const line = leads && (query.status === "waitlisted" || query.status === "requested");
  const [past, order] = line ? ([sql`>`, asc] as const) : ([sql`<`, desc] as const);
  const at = sql<number>`coalesce(${clubMembers.joinedAt}, ${clubMembers.requestedAt}, 0)`;
  const rows = await db
    .select({ seat: clubMembers, at })
    .from(clubMembers)
    .where(
      and(
        eq(clubMembers.clubId, viewer.clubId),
        leads
          ? query.status
            ? eq(clubMembers.status, query.status)
            : undefined
          : inArray(clubMembers.status, SEATED),
        leads ? undefined : notBlocked(db, viewer.userId, clubMembers.userId),
        after
          ? sql`(${at} ${past} ${after.at} OR (${at} = ${after.at} AND ${clubMembers.userId} ${past} ${after.id}))`
          : undefined,
      ),
    )
    .orderBy(order(at), order(clubMembers.userId))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const last = rows.length > PAGE ? page[page.length - 1] : undefined;
  return {
    people: await people(
      db,
      viewer.clubId,
      page.map((r) => r.seat),
      leads,
      viewer.userId,
    ),
    nextCursor: last ? encodeCursor(last.at, last.seat.userId) : null,
  };
}

/** The addresses the leader may see: current seats whose reader ticked the box. */
export async function readEmails(db: Db, readId: string, leaderId: string): Promise<W.ReadEmails> {
  const rows = await db
    .select({
      userId: clubMembers.userId,
      name: sql<string>`coalesce(${profiles.displayName}, ${profiles.username}, ${user.name})`,
      email: user.email,
      sharedAt: clubMembers.shareEmailAt,
    })
    .from(clubMembers)
    .innerJoin(user, eq(user.id, clubMembers.userId))
    .leftJoin(profiles, eq(profiles.id, clubMembers.userId))
    .where(
      and(
        eq(clubMembers.clubId, readId),
        eq(clubMembers.shareEmail, true),
        inArray(clubMembers.status, SEATED),
        ne(clubMembers.userId, leaderId),
      ),
    )
    .orderBy(clubMembers.shareEmailAt);
  return { emails: rows.map((r) => ({ ...r, sharedAt: ms(r.sharedAt) ?? 0 })) };
}
