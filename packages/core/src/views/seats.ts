// Seats and people in their wire shape. A reader sees who else has a seat; the leaders also see who is waiting, removed or muted, and
// each person's progress. An email address goes to the leader alone, and only for a current seat whose reader ticked the box.
import type * as W from "@foxing/types";
import { decodeCursor, encodeCursor } from "@dustinedwards/site-runtime/d1";
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db";
import { canModerate, SEATED } from "../domain/membership";
import { orderViews } from "../domain/orders";
import { knownZone } from "../domain/push";
import { dayOf } from "../domain/read-schedule";
import * as clubsRepo from "../repositories/clubs";
import * as ordersRepo from "../repositories/orders";
import { getProfileSummaries } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import { notBlocked } from "../repositories/safety";
import { clubMembers, follows, profiles, user } from "../schema";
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

type Group = Pick<clubsRepo.Club, "id" | "joinQuestions">;

async function people(db: Db, group: Group, seats: Seat[], leads: boolean, viewerId?: string) {
  const readId = group.id;
  const ids = seats.map((s) => s.userId);
  const [summaries, progress, shared] = await Promise.all([
    getProfileSummaries(db, ids),
    leads ? readsRepo.progressByPerson(db, readId, ids) : null,
    viewerId ? sharedProgress(db, readId, ids, viewerId) : null,
  ]);
  const questions = group.joinQuestions ?? [];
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
  const group = await clubsRepo.getClubById(db, seat.clubId);
  return (await people(db, group ?? { id: seat.clubId, joinQuestions: null }, [seat], true))[0];
}

/**
 * GET /reads/:id/people, for a seat. Readers get the current seats, without anyone they blocked; leaders get every status, or the
 * one they ask for.
 */
export async function readPeople(
  db: Db,
  group: Group,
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
      group,
      page.map((r) => r.seat),
      leads,
      viewer.userId,
    ),
    nextCursor: last ? encodeCursor(last.at, last.seat.userId) : null,
  };
}

/** Current seats with each person's name, oldest first. */
function seated<Extra extends { email?: typeof user.email }>(
  db: Db,
  clubId: string,
  extra: Extra,
  ...only: (SQL | undefined)[]
) {
  return db
    .select({
      userId: clubMembers.userId,
      name: sql<string>`coalesce(${profiles.displayName}, ${profiles.username}, ${user.name})`,
      username: profiles.username,
      role: clubMembers.role,
      sharedAt: clubMembers.shareEmailAt,
      joinedAt: clubMembers.joinedAt,
      ...extra,
    })
    .from(clubMembers)
    .innerJoin(user, eq(user.id, clubMembers.userId))
    .leftJoin(profiles, eq(profiles.id, clubMembers.userId))
    .where(and(eq(clubMembers.clubId, clubId), inArray(clubMembers.status, SEATED), ...only));
}

/** The addresses the leader may see: current seats whose reader ticked the box and, on a writer's page, followers who did. */
export async function readEmails(db: Db, readId: string, leaderId: string): Promise<W.ReadEmails> {
  const rows = await seated(
    db,
    readId,
    { email: user.email },
    eq(clubMembers.shareEmail, true),
    ne(clubMembers.userId, leaderId),
  ).orderBy(clubMembers.shareEmailAt);
  const followers = (await clubsRepo.getClubById(db, readId))?.isWriter
    ? await db
        .select({
          userId: user.id,
          name: sql<string>`coalesce(${profiles.displayName}, ${profiles.username}, ${user.name})`,
          email: user.email,
          sharedAt: follows.shareEmailAt,
        })
        .from(follows)
        .innerJoin(user, eq(user.id, follows.followerId))
        .leftJoin(profiles, eq(profiles.id, follows.followerId))
        .where(and(eq(follows.followingId, leaderId), eq(follows.shareEmail, true)))
        .orderBy(follows.shareEmailAt)
    : [];
  // A member who also follows is one person, once, as a member.
  const people = new Map(
    [...followers.map((f) => ({ ...f, joinedAt: null })), ...rows].map((r) => [r.userId, r]),
  );
  return {
    emails: [...people.values()].map(({ userId, name, email, sharedAt, joinedAt }) => ({
      userId,
      name,
      email,
      sharedAt: ms(sharedAt) ?? 0,
      joinedAt: ms(joinedAt),
    })),
  };
}

/** The leaders' file of who is in a book club: a name, a username, the role and the day each joined. No email is in it. */
export async function clubMembersFile(db: Db, club: clubsRepo.Club) {
  const rows = await seated(db, club.id, {}).orderBy(clubMembers.joinedAt);
  return rows.map((r) => ({
    name: r.name,
    username: r.username ?? "",
    role: r.role === "owner" ? "leader" : r.role === "moderator" ? "co-leader" : "member",
    joined: r.joinedAt ? dayOf(r.joinedAt, knownZone(club.timezone)) : "",
  }));
}
