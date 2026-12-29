// A read changes hands: its leader gives it to someone in it, or deletes their account and it goes to whoever may take it.
import type { AccountRead, SeatRole } from "@foxing/types";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { inList, type Db } from "../db";
import type { EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { chapterSpans } from "../repositories/reads";
import {
  books,
  clubMeetings,
  clubMembers,
  clubPolls,
  clubThreads,
  clubs,
  notifications,
  profiles,
  readingLists,
} from "../schema";
import { bookKind } from "./chapters";
import { requireClub, requireLeader, type SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { canModerate, isActiveMember, rankSuccessors } from "./membership";
import { readState } from "./reads";

type Read = clubsRepo.Club;

/**
 * The statements that move a read whole to a new leader. `leaving` is an account being deleted: then everything the old leader
 * started in the read moves too, so one person going never deletes everyone else's talk. Otherwise the chapter threads move alone.
 */
function handOverStatements(
  db: Db,
  read: Pick<Read, "id" | "name">,
  fromId: string,
  toId: string,
  leaving: boolean,
): BatchItem<"sqlite">[] {
  const inRead = (t: { clubId: SQLiteColumn }) => eq(t.clubId, read.id);
  const now = new Date();
  // The read moves only while the one handing it over still leads it, and the rest follows only where this write moved it (its
  // own stamp says so): a second hand-over in the same moment, to the same person or another, changes nothing.
  const moved = sql`EXISTS (SELECT 1 FROM clubs WHERE id = ${read.id} AND creator_id = ${toId} AND updated_at = ${now.getTime()})`;
  return [
    db
      .update(clubs)
      .set({ creatorId: toId, updatedAt: now })
      .where(and(eq(clubs.id, read.id), eq(clubs.creatorId, fromId)))
      .returning({ id: clubs.id }),
    // The list of books it wants to read is the club's, whoever leads it.
    db
      .update(readingLists)
      .set({ userId: toId })
      .where(
        sql`${readingLists.id} = (SELECT want_list_id FROM clubs WHERE id = ${read.id}) AND ${moved}`,
      ),
    db
      .update(clubMembers)
      .set({ role: "moderator" })
      .where(and(inRead(clubMembers), eq(clubMembers.userId, fromId), moved)),
    db
      .update(clubMembers)
      .set({ role: "owner", status: "active", payBy: null })
      .where(and(inRead(clubMembers), eq(clubMembers.userId, toId), moved)),
    db
      .update(clubThreads)
      .set({
        authorId: toId,
        // Handed over by a deleted account, a discussion of its own keeps its title and nobody's name.
        ...(leaving && {
          authorGone: sql`${clubThreads.chapterId} IS NULL AND ${clubThreads.meetingId} IS NULL`,
        }),
      })
      .where(
        and(
          inRead(clubThreads),
          eq(clubThreads.authorId, fromId),
          leaving ? undefined : isNotNull(clubThreads.chapterId),
          moved,
        ),
      ),
    ...(leaving
      ? [
          db
            .update(clubPolls)
            .set({ createdBy: toId })
            .where(and(inRead(clubPolls), eq(clubPolls.createdBy, fromId), moved)),
          db
            .update(clubMeetings)
            .set({ createdBy: toId })
            .where(and(inRead(clubMeetings), eq(clubMeetings.createdBy, fromId), moved)),
        ]
      : []),
    db.insert(notifications).values({
      userId: toId,
      type: "club_ownership",
      title: `You now lead ${read.name}`,
      body: leaving
        ? "Its leader deleted their account and handed the read to you."
        : "Its leader handed the read to you.",
      data: { clubId: read.id },
    }),
  ];
}

type ReadBook = Pick<typeof books.$inferSelect, "sourceType" | "addedBy"> | undefined;

/** A writer's page, or a read of its leader's own release: nobody else may lead it. */
const isOwnRelease = (read: Read, book: ReadBook) =>
  read.isWriter || (!!book && bookKind(book) === "release" && book.addedBy === read.creatorId);

/** Who may take a read over: a seat, and for a read with a price a co-leader who can be paid. Never for the leader's own release. */
async function canTakeOver(
  read: Read,
  book: ReadBook,
  seat: { userId: string; status: string; role: string } | null,
  billing: SeatBilling,
): Promise<"ok" | "no_seat" | "own_release" | "writer" | "payouts"> {
  if (!seat || seat.userId === read.creatorId || !isActiveMember(seat.status)) return "no_seat";
  if (isOwnRelease(read, book)) return "own_release";
  const release = !!book && bookKind(book) === "release";
  // Its leader's reads open the text, so the writer leading this one would give the whole book to everyone in it.
  if (release && book.addedBy === seat.userId) return "writer";
  if (!read.priceCents) return "ok";
  const paid = canModerate(seat.role as "member") && (await billing.payoutsEnabled(seat.userId));
  return paid ? "ok" : "payouts";
}

export async function handOverRead(
  db: Db,
  actor: EventActor,
  readId: string,
  toUserId: string,
  billing: SeatBilling,
): Promise<Read> {
  const read = await requireLeader(db, readId, actor.userId);
  const [seat, [book]] = await Promise.all([
    clubsRepo.getMembership(db, readId, toUserId),
    db
      .select()
      .from(books)
      .where(eq(books.id, read.currentBookId ?? "")),
  ]);
  const answer = await canTakeOver(read, book, seat, billing);
  if (answer === "no_seat") throw domainErrors.validation("Pick someone with a seat in this read.");
  if (answer === "own_release") {
    throw domainErrors.conflict("A read of your own release cannot be handed over.");
  }
  if (answer === "writer")
    throw domainErrors.conflict("A read cannot be handed to the writer of its book.");
  if (answer === "payouts") {
    throw domainErrors.payoutsRequired(
      "A read with a price can only go to a co-leader who has set up payouts.",
    );
  }
  const stmts = handOverStatements(db, read, actor.userId, toUserId, false);
  const [led] = await db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  if (!(led as unknown[]).length)
    throw domainErrors.conflict("This read changed hands. Open it again.");
  await billing.leaderChanged(readId, toUserId);
  return requireClub(db, readId);
}

/**
 * GET /account/reads: what deleting the account does to each read the person leads, so one person leaving never deletes everyone
 * else's talk. A read goes to someone who may take it over (canTakeOver), or is canceled with refunds and goes with
 * the account. `refundCents` is what canceling it would give back to its readers.
 */
export async function accountReads(
  db: Db,
  userId: string,
  billing: SeatBilling,
): Promise<AccountRead[]> {
  // A book's forum belongs to Foxing's own account in name only: nobody leads it, and it is never handed on or canceled.
  const led = await db
    .select()
    .from(clubs)
    .where(and(eq(clubs.creatorId, userId), eq(clubs.isForum, false)));
  const spans = await chapterSpans(
    db,
    led.map((r) => r.id),
  );
  const [everySeat, theirBooks] = await Promise.all([
    db
      .select({ seat: clubMembers, username: profiles.username, displayName: profiles.displayName })
      .from(clubMembers)
      .leftJoin(profiles, eq(profiles.id, clubMembers.userId))
      .where(
        inList(
          clubMembers.clubId,
          led.map((r) => r.id),
        ),
      ),
    db
      .select()
      .from(books)
      .where(
        inList(
          books.id,
          led.flatMap((r) => r.currentBookId ?? []),
        ),
      ),
  ]);
  const out: AccountRead[] = [];
  for (const read of led) {
    const seats = everySeat.filter((s) => s.seat.clubId === read.id);
    const book = theirBooks.find((b) => b.id === read.currentBookId);
    const ranked = rankSuccessors(
      seats.map((s) => ({
        ...s.seat,
        username: s.username,
        name: s.displayName || s.username || "A reader",
      })),
      userId,
    );
    const candidates: AccountRead["candidates"] = [];
    // A draft has nobody in it who knows it: it goes with the account.
    for (const seat of read.publishedAt ? ranked : []) {
      const answer = await canTakeOver(read, book, seat, billing);
      if (answer === "ok") {
        const { userId, name, username } = seat;
        candidates.push({ userId, name, username, role: seat.role as SeatRole });
      }
    }
    const state = readState(read, spans.get(read.id), Date.now());
    const due = await billing.refundsDue(read.id, "canceled");
    out.push({
      read: { id: read.id, slug: read.slug, title: read.name },
      state,
      isPaid: !!read.priceCents,
      outcome:
        candidates.length > 0
          ? "hand_over"
          : isOwnRelease(read, book) && state === "finished"
            ? "keep"
            : "cancel",
      candidates,
      suggested: candidates[0]?.userId ?? null,
      refundCents: due.cents ?? 0,
    });
  }
  return out;
}

/** The leader's choice per read: who takes it over, or null to cancel it. A read left out goes to its suggested successor. */
export type ClubSuccessors = Record<string, string | null>;

/** The hand-overs a deletion makes, and the reads it cancels instead. A pick nobody may make is refused before anything is deleted. */
export async function handoverPlan(
  db: Db,
  userId: string,
  chosen: ClubSuccessors,
  billing: SeatBilling,
) {
  const plan = await accountReads(db, userId, billing);
  const led = new Set(plan.map((r) => r.read.id));
  for (const id of Object.keys(chosen)) {
    if (!led.has(id)) throw domainErrors.validation("That read is not yours to hand over.");
  }
  const stmts: BatchItem<"sqlite">[] = [];
  const canceled: [readId: string, state: AccountRead["state"]][] = [];
  const handed: [readId: string, toUserId: string][] = [];
  for (const { read, candidates, suggested, state } of plan) {
    const pick = read.id in chosen ? chosen[read.id] : suggested;
    if (pick === null) {
      if (state !== "draft") canceled.push([read.id, state]);
      continue;
    }
    if (!candidates.some((c) => c.userId === pick)) {
      throw domainErrors.validation(`Pick someone who can take over ${read.title}.`);
    }
    stmts.push(...handOverStatements(db, { id: read.id, name: read.title }, userId, pick, true));
    handed.push([read.id, pick]);
  }
  return { stmts, canceled, handed };
}
