// Club data access: no permission logic and no event emission (domain/reads.ts); writes run after the domain layer authorized them,
// and this file never touches a Durable Object. Threads and posts are in clubs-threads.ts, polls and meetings in
// clubs-events.ts (re-exported below).
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { customAlphabet, nanoid } from "nanoid";
import { type Db, inList, insertChunks, likeContains } from "../db";
import { uniqueSlug } from "@drdustinedwards/site-helpers/slug";
import { SEATED } from "../domain/membership";
import type { ClubMemberRole, ClubMemberStatus } from "../enums";
import {
  type clubMeetingRsvps,
  type clubMeetings,
  clubMembers,
  type clubPollVotes,
  type clubPolls,
  type clubPosts,
  type clubThreads,
  clubs,
  readingLists,
} from "../schema";

export type Club = typeof clubs.$inferSelect;
export type ClubMember = typeof clubMembers.$inferSelect;
export type ClubThread = typeof clubThreads.$inferSelect;
export type ClubPost = typeof clubPosts.$inferSelect;
export type ClubPoll = typeof clubPolls.$inferSelect;
export type ClubPollVote = typeof clubPollVotes.$inferSelect;
export type ClubMeeting = typeof clubMeetings.$inferSelect;
export type ClubMeetingRsvp = typeof clubMeetingRsvps.$inferSelect;

const joinCodeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const makeJoinCode = customAlphabet(joinCodeAlphabet, 10);

export function generateJoinCode(): string {
  return makeJoinCode();
}

/** Published, not called off and not closed: the groups the timed jobs work for. */
export const live = and(
  isNotNull(clubs.publishedAt),
  isNull(clubs.cancelledAt), // codespell:ignore
  isNull(clubs.deletedAt),
);
/** Live, and its leader has not finished it. */
export const running = and(live, isNull(clubs.finishedAt));
/** What anyone may be shown in a list: public and live, never a writer's page or a book's forum. */
export const listed = and(
  live,
  eq(clubs.visibility, "public"),
  eq(clubs.isWriter, false),
  eq(clubs.isForum, false),
);
/** The `isBookClub` of domain/book-clubs.ts, in SQL. */
export const isBookClub = and(
  isNotNull(clubs.publishedAt),
  isNull(clubs.currentBookId),
  isNull(clubs.clubId),
  eq(clubs.isWriter, false),
);

/** Which of these groups are book clubs. The rest are reads. */
export async function bookClubIds(db: Db, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: clubs.id })
    .from(clubs)
    .where(and(inList(clubs.id, ids), isBookClub));
  return new Set(rows.map((r) => r.id));
}

export const clubKind = sql<"club" | "read">`CASE WHEN ${isBookClub} THEN 'club' ELSE 'read' END`;

/** PUBLIC clubs with a slug only, so it is safe on the anonymous suggest endpoint. */
export async function searchClubs(
  db: Db,
  query: string,
  limit = 4,
): Promise<{ id: string; slug: string; name: string; kind: "club" | "read" }[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const rows = await db
    .select({
      id: clubs.id,
      slug: clubs.slug,
      name: clubs.name,
      kind: clubKind,
    })
    .from(clubs)
    .where(and(likeContains(clubs.name, q), listed, isNotNull(clubs.slug)))
    .orderBy(desc(clubs.updatedAt), desc(clubs.id))
    .limit(limit);
  return rows.flatMap(({ slug, ...r }) => (slug ? [{ ...r, slug }] : []));
}

/** Its leader's seat, and a seat waiting for each person invited, are written with it. With no `publishedAt` it is a draft. */
export async function createClub(
  db: Db,
  creatorId: string,
  input: Partial<typeof clubs.$inferInsert> & { name: string },
  invite: string[] = [],
): Promise<Club> {
  const id = nanoid();
  const now = new Date();
  const owner = { clubId: id, userId: creatorId, status: "active", role: "owner", joinedAt: now };
  const invited = invite.map((userId) => ({
    clubId: id,
    userId,
    status: "invited",
    invitedBy: creatorId,
  }));
  const [[club]] = await db.batch([
    db
      .insert(clubs)
      .values({
        ...input,
        id,
        slug: await uniqueSlug(input.name, { fallback: "club" }),
        creatorId,
        joinCode: generateJoinCode(),
        createdAt: now,
        updatedAt: now,
      })
      .returning(),
    db.insert(clubMembers).values(owner),
    ...insertChunks(invited, (rows) => db.insert(clubMembers).values(rows)),
  ]);
  return club;
}

/** A club its leader closed cannot be found by id, address or code; only book-clubs.ts, which restores it, reads past this. */
const open = isNull(clubs.deletedAt);

export async function getClubById(db: Db, id: string): Promise<Club | null> {
  const [row] = await db
    .select()
    .from(clubs)
    .where(and(eq(clubs.id, id), open))
    .limit(1);
  return row ?? null;
}

/** A page's address names a club or read by its slug, or by its id. */
export async function getClubByIdOrSlug(db: Db, idOrSlug: string): Promise<Club | null> {
  const rows = await db
    .select()
    .from(clubs)
    .where(and(or(eq(clubs.id, idOrSlug), eq(clubs.slug, idOrSlug)), open));
  return rows.find((r) => r.id === idOrSlug) ?? rows[0] ?? null;
}

export async function getClubByJoinCode(db: Db, code: string): Promise<Club | null> {
  const [row] = await db
    .select()
    .from(clubs)
    .where(and(eq(clubs.joinCode, code), open))
    .limit(1);
  return row ?? null;
}

export async function listPublicClubs(db: Db, limit = 50): Promise<Club[]> {
  return db.select().from(clubs).where(listed).orderBy(desc(clubs.createdAt)).limit(limit);
}

export async function listPublicClubsReading(db: Db, bookId: string, limit = 3): Promise<Club[]> {
  return db
    .select()
    .from(clubs)
    .where(and(listed, eq(clubs.currentBookId, bookId)))
    .orderBy(desc(clubs.updatedAt))
    .limit(limit);
}

export async function updateClub(
  db: Db,
  id: string,
  patch: Partial<typeof clubs.$inferInsert>,
): Promise<Club | null> {
  const [row] = await db
    .update(clubs)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(clubs.id, id))
    .returning();
  return row ?? null;
}

export async function rotateJoinCode(db: Db, id: string): Promise<string> {
  const code = generateJoinCode();
  await db.update(clubs).set({ joinCode: code, updatedAt: new Date() }).where(eq(clubs.id, id));
  return code;
}

/** Deletes for good, by cascade, members, threads, posts, polls and meetings with it. False when there was no such club. */
/**
 * Deletes the rows of `clubs` that match, and a book club's want list with it: the list hangs on its leader's account with every
 * member's words on it, and left behind it would read as the leader's own. Returns how many rows went.
 */
export async function deleteClubs(db: Db, which: SQL): Promise<number> {
  const lists = db.select({ id: clubs.wantListId }).from(clubs).where(which);
  const [, gone] = await db.batch([
    db.delete(readingLists).where(inArray(readingLists.id, lists)),
    db.delete(clubs).where(which).returning({ id: clubs.id }),
  ]);
  return gone.length;
}

export async function deleteClub(db: Db, id: string): Promise<boolean> {
  return (await deleteClubs(db, eq(clubs.id, id))) > 0;
}

export async function getMembership(
  db: Db,
  clubId: string,
  userId: string,
): Promise<ClubMember | null> {
  const [row] = await db
    .select()
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId)))
    .limit(1);
  return row ?? null;
}

async function countSeats(db: Db, clubId: string, ...which: SQL[]): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), ...which));
  return row?.n ?? 0;
}

export const countActiveMembers = (db: Db, clubId: string) =>
  countSeats(db, clubId, inArray(clubMembers.status, SEATED));

/** A seat held for someone who has been let in and still has time to pay. */
type SeatColumns = { status: AnySQLiteColumn; payBy: AnySQLiteColumn };
const held = (seat: SeatColumns, now: Date) =>
  and(eq(seat.status, "pending_payment"), gt(seat.payBy, now))!;

/** The one test of a taken seat, for every write that counts them: a seated person's, or one still held for its payer. */
export const takesSeat = (seat: SeatColumns, now: Date) =>
  or(inArray(seat.status, SEATED), held(seat, now))!;

export const countHeldSeats = (db: Db, clubId: string, now: Date) =>
  countSeats(db, clubId, held(clubMembers, now));

export const countWaitlisted = (db: Db, clubId: string) =>
  countSeats(db, clubId, eq(clubMembers.status, "waitlisted"));

export async function countActiveMembersFor(
  db: Db,
  clubIds: string[],
): Promise<Map<string, number>> {
  if (clubIds.length === 0) return new Map();
  const rows = await db
    .select({ clubId: clubMembers.clubId, n: count() })
    .from(clubMembers)
    .where(and(inList(clubMembers.clubId, clubIds), inArray(clubMembers.status, SEATED)))
    .groupBy(clubMembers.clubId);
  return new Map(rows.map((r) => [r.clubId, r.n]));
}

/** The statement itself, to await or to batch. */
export function upsertMembership(
  db: Db,
  clubId: string,
  userId: string,
  values: {
    status: ClubMemberStatus;
    role?: ClubMemberRole;
    invitedBy?: string | null;
    requestedAt?: Date | null;
    joinedAt?: Date | null;
  },
) {
  return db
    .insert(clubMembers)
    .values({
      clubId,
      userId,
      status: values.status,
      role: values.role ?? "member",
      invitedBy: values.invitedBy ?? null,
      requestedAt: values.requestedAt ?? null,
      joinedAt: values.joinedAt ?? null,
    })
    .onConflictDoUpdate({
      target: [clubMembers.clubId, clubMembers.userId],
      set: {
        status: values.status,
        ...(values.role ? { role: values.role } : {}),
        joinedAt: values.joinedAt ?? null,
        // A person who comes back goes to the end of the line, not to the place they once held.
        requestedAt: values.requestedAt ?? null,
        ...(values.invitedBy && { invitedBy: values.invitedBy }),
      },
    });
}

/**
 * `from` makes the change only while the seat is still in one of those states: a ban, a decline or a leave in the meantime stands.
 * `seats` makes it only while fewer than that many are taken, counted by the write itself, so two people cannot both get the last.
 */
export async function setMemberStatus(
  db: Db,
  clubId: string,
  userId: string,
  status: ClubMemberStatus,
  extra: Partial<typeof clubMembers.$inferInsert> = {},
  from?: ClubMemberStatus[],
  seats: number | null = null,
): Promise<ClubMember | null> {
  const others = alias(clubMembers, "others");
  const taken = db
    .select({ n: sql`count(*)` })
    .from(others)
    .where(
      and(eq(others.clubId, clubId), ne(others.userId, userId), takesSeat(others, new Date())),
    );
  const [row] = await db
    .update(clubMembers)
    // The leader's leave to see the earnings goes with the seat, and does not come back with a new one.
    .set({
      status,
      ...((status === "left" || status === "banned") && { seesMoney: false }),
      ...extra,
    })
    .where(
      and(
        eq(clubMembers.clubId, clubId),
        eq(clubMembers.userId, userId),
        from && inArray(clubMembers.status, from),
        seats === null ? undefined : sql`${taken} < ${seats}`,
      ),
    )
    .returning();
  return row ?? null;
}

export async function setMemberRole(
  db: Db,
  clubId: string,
  userId: string,
  role: ClubMemberRole,
): Promise<ClubMember | null> {
  const [row] = await db
    .update(clubMembers)
    .set({ role })
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId)))
    .returning();
  return row ?? null;
}

export async function setMemberMute(
  db: Db,
  clubId: string,
  userId: string,
  mutedUntil: Date | null,
  mutedBy: string,
): Promise<ClubMember | null> {
  const [row] = await db
    .update(clubMembers)
    .set({ mutedUntil, mutedBy })
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId)))
    .returning();
  return row ?? null;
}

/** Everyone on a waiting list of a running read, longest wait first. */
export async function listWaitlisted(db: Db): Promise<{ readId: string; userId: string }[]> {
  return db
    .select({ readId: clubMembers.clubId, userId: clubMembers.userId })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(and(eq(clubMembers.status, "waitlisted"), running))
    .orderBy(asc(clubMembers.requestedAt));
}

async function memberIds(db: Db, clubId: string, statuses: readonly ClubMemberStatus[]) {
  const rows = await db
    .select({ userId: clubMembers.userId })
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), inArray(clubMembers.status, statuses)));
  return rows.map((r) => r.userId);
}

export const listActiveMemberIds = async (db: Db, clubId: string, exclude?: string) =>
  (await memberIds(db, clubId, SEATED)).filter((id) => id !== exclude);

export const listInvitedIds = (db: Db, clubId: string) => memberIds(db, clubId, ["invited"]);

export * from "./clubs-events";
export * from "./clubs-threads";
