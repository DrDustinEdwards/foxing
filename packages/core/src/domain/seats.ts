// Seats: every move a row of `club_members` makes (membership.ts holds the pure rules). Each write commits to D1 and emits; the
// route then closes the live sockets of a seat that stopped being one. A paid seat is never made active here: it waits in
// `pending_payment` until Stripe says paid (order-events.ts).
import type { JoinReadInput } from "@foxing/types";
import type * as W from "@foxing/types";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "../db";
import type { ClubMemberStatus } from "../enums";
import { emit, type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { getProfileById } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import { blockedWithLeaders, forgetHeld } from "../repositories/safety";
import { annotations, clubPosts, clubThreads } from "../schema";
import { isClubMember, memberJoined, memberLeft, requireFreeToGo } from "./book-clubs";
import { requireActive, requireClub, requireModerator, type SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import * as membership from "./membership";
import { isJoinable, readState } from "./reads";
import { each } from "./settle";
import { assertAllowed } from "./word-filter";

type Seat = clubsRepo.ClubMember;
type Read = clubsRepo.Club;

/** A person sits in at most this many unfinished reads. */
const JOINED_LIMIT = 50;

/** The box is the reader's own, unticked until they tick it, and only for someone who has confirmed they are 18. */
async function seatChoices(db: Db, userId: string, input: JoinReadInput, now: Date) {
  if (input.shareEmail && !(await getProfileById(db, userId))?.adultConfirmedAt) {
    throw domainErrors.adultRequired();
  }
  return {
    ...(input.ownCopy !== undefined && { ownCopy: input.ownCopy }),
    ...(input.notify !== undefined && { notify: input.notify }),
    ...(input.shareEmail !== undefined && {
      shareEmail: input.shareEmail,
      shareEmailAt: input.shareEmail ? now : null,
    }),
  };
}

/** A class: one payer bought its seats, and readers join free with the code until those are used. */
const isClass = (read: Read) => read.priceKind === "group";

/** How many seats a read has, null for no limit. The leader's own seat is not one a class's payer bought. */
const seatsIn = (read: Read) => (isClass(read) ? read.seatsPaid + 1 : read.maxMembers);

/**
 * Joins a read, or accepts an invitation to it. A free seat is active at once, or waits for the leader or for room. A priced seat
 * is held unpaid for half an hour and goes on to checkout. A link-only read is joined by its code or an invitation, never by its id.
 * A book club's read is its members' alone, and to them it is an invitation. Joining a club seats the person in what it is reading.
 */
export async function joinRead(
  db: Db,
  actor: EventActor,
  readId: string,
  input: JoinReadInput = {},
  opts: { viaCode?: boolean; now?: Date } = {},
): Promise<Seat> {
  const now = opts.now ?? new Date();
  const read = await requireClub(db, readId);
  const existing = await clubsRepo.getMembership(db, readId, actor.userId);
  const inClub = await isClubMember(db, read, actor.userId);
  const invited = existing?.status === "invited" || inClub;
  if (existing?.status === "banned") {
    throw domainErrors.forbidden("You were removed from this read.");
  }
  if (existing && !membership.canJoinFrom(existing.status)) return existing;
  if (!read.publishedAt || (read.visibility === "private" && !opts.viaCode && !invited)) {
    throw domainErrors.notFound("Read not found.");
  }
  // A block between this person and anyone leading it, either way: the read is not there for them, and nothing says why.
  if ((await blockedWithLeaders(db, [actor.userId], readId)).size > 0) {
    throw domainErrors.notFound("Read not found.");
  }
  if (read.clubId && !inClub) throw domainErrors.forbidden("Join its book club to read with it.");
  // A read its leader marked for adults takes the same confirm as paying does, invited or not.
  if (read.adultsOnly && !(await getProfileById(db, actor.userId))?.adultConfirmedAt) {
    throw domainErrors.adultRequired();
  }
  if (read.isWriter && !read.priceCents)
    throw domainErrors.conflict("This writer has no membership to join.");
  const span = (await readsRepo.chapterSpans(db, [readId])).get(readId);
  if (!isJoinable(read, readState(read, span, now.getTime()))) {
    throw domainErrors.conflict("This read is not taking new readers.");
  }
  if ((await readsRepo.countOpenReads(db, actor.userId)).joined >= JOINED_LIMIT) {
    throw domainErrors.quota(`You can be in ${JOINED_LIMIT} unfinished reads at a time.`);
  }
  const choices = await seatChoices(db, actor.userId, input, now);
  const asked = answersTo(read, input, existing);

  const taken = await clubsRepo.countActiveMembers(db, readId);
  if (isClass(read) && taken >= read.seatsPaid + 1) throw domainErrors.readFull();
  let status = membership.resolveJoinStatus(
    {
      memberApproval: read.memberApproval,
      maxMembers: read.maxMembers,
      paid: !!read.priceCents && !isClass(read),
      invited,
    },
    await takenWithLine(db, read, taken, now),
  );
  // They wait in line first, and get the seat only while there is one: two people can ask for the last at the same moment.
  const seats = status === "active" || status === "pending_payment" ? seatsIn(read) : null;
  const line = status === "requested" ? status : "waitlisted";
  await clubsRepo.upsertMembership(db, readId, actor.userId, {
    status: line,
    role: "member",
    requestedAt: now,
  });
  const answered = { ...choices, ...asked, payBy: null };
  let seat = await clubsRepo.setMemberStatus(
    db,
    readId,
    actor.userId,
    status,
    {
      ...answered,
      ...(status !== line && { requestedAt: null }),
      ...(status === "active" && { joinedAt: now }),
      ...(status === "pending_payment" && {
        payBy: new Date(now.getTime() + membership.SEAT_HOLD_MS),
      }),
    },
    undefined,
    seats,
  );
  if (!seat) {
    status = "waitlisted";
    seat = await clubsRepo.setMemberStatus(
      db,
      readId,
      actor.userId,
      isClass(read) ? "left" : status,
      answered,
    );
    if (isClass(read)) throw domainErrors.readFull();
  }

  if (status === "active") {
    await emit(db, "read.seat.confirmed", actor, {
      recipientIds: [actor.userId],
      readId,
      readTitle: read.name,
    });
    await emit(db, "club.member.joined", actor, {
      clubId: readId,
      clubName: read.name,
      isPrivate: read.visibility === "private",
    });
    await memberJoined(db, read, actor.userId, now);
  } else if (status === "requested") {
    await emit(db, "club.join.requested", actor, {
      clubId: readId,
      clubName: read.name,
      ownerId: read.creatorId,
    });
  }
  return seat as Seat;
}

/**
 * What a read or club asks of a person who joins: its rules agreed to, and an answer to each of the leader's questions. A person who
 * agreed before (they left and came back) is not asked to agree again.
 */
export function answersTo(read: Read, input: JoinReadInput, existing: Seat | null) {
  if (read.rules && !input.agreeRules && !existing?.rulesAgreedAt)
    throw domainErrors.validation("Agree to the rules to join.");
  const questions = read.joinQuestions ?? [];
  const answers = questions.map((_, i) => input.answers?.[i]?.trim() ?? "");
  if (answers.some((answer) => !answer))
    throw domainErrors.validation("Answer the leader's questions to join.");
  assertAllowed(...answers);
  return {
    ...(questions.length > 0 && { joinAnswers: answers }),
    ...(read.rules && input.agreeRules && { rulesAgreedAt: new Date() }),
  };
}

/** Whether a seat still owes the rules or an answer: what stops a person paying their way past them. */
export function owesAsks(read: Read, seat: Seat | null) {
  return (
    (!!read.rules && !seat?.rulesAgreedAt) ||
    (read.joinQuestions?.length ?? 0) > (seat?.joinAnswers?.length ?? 0)
  );
}

/** GET /reads/:id/joining: the rules and questions, for anyone who could join, and the welcome for a person with a seat. */
export async function joinAsks(
  db: Db,
  idOrSlug: string,
  viewerId: string,
  code?: string,
): Promise<W.JoinAsks> {
  const read = await clubsRepo.getClubByIdOrSlug(db, idOrSlug);
  const seat = read && (await clubsRepo.getMembership(db, read.id, viewerId));
  const hidden =
    !read?.publishedAt ||
    read.isForum ||
    seat?.status === "banned" ||
    (read.visibility === "private" && !seat && code !== read.joinCode);
  if (hidden || (await blockedWithLeaders(db, [viewerId], read.id)).size > 0)
    throw domainErrors.notFound("Read not found.");
  return {
    rules: read.rules,
    questions: read.joinQuestions ?? [],
    welcome: membership.isActiveMember(seat?.status) ? read.welcome : null,
  };
}

export async function joinByCode(
  db: Db,
  actor: EventActor,
  code: string,
  input: JoinReadInput = {},
): Promise<{ seat: Seat; read: Read }> {
  const read = await clubsRepo.getClubByJoinCode(db, code);
  if (!read) throw domainErrors.notFound("This invite link is no longer valid.");
  return { seat: await joinRead(db, actor, read.id, input, { viaCode: true }), read };
}

/** A seat's own choices: reading their own copy, and sharing their email with the leader. */
export async function updateSeat(
  db: Db,
  actor: EventActor,
  readId: string,
  input: JoinReadInput,
  now = new Date(),
): Promise<Seat> {
  const seat = await requireActive(db, readId, actor.userId);
  const choices = await seatChoices(db, actor.userId, input, now);
  const status = seat.status as ClubMemberStatus;
  return (await clubsRepo.setMemberStatus(db, readId, actor.userId, status, choices)) as Seat;
}

/**
 * Leaves, or declines an invitation. Never the leader, and never out of a ban: a removed reader who "left" could join again. Leaving
 * a book club leaves what it is reading. Returns every read left, for the route to close their live sockets.
 */
export async function leaveRead(
  db: Db,
  actor: EventActor,
  readId: string,
  billing: SeatBilling,
  keepWriting = true,
): Promise<string[]> {
  const read = await requireClub(db, readId);
  const seat = await clubsRepo.getMembership(db, readId, actor.userId);
  if (!seat) throw domainErrors.notFound("Read not found.");
  if (read.creatorId === actor.userId) {
    throw domainErrors.conflict("The leader cannot leave. Hand the read over, or end it.");
  }
  if (seat.status === "banned") throw domainErrors.forbidden("You were removed from this read.");
  await requireFreeToGo(db, read, actor.userId);
  // Stripe first: a leave that Stripe could not stop charging for has not happened, and is asked again.
  if (membership.isActiveMember(seat.status)) await billing.stopSeatBilling(readId, actor.userId);
  await clubsRepo.setMemberStatus(db, readId, actor.userId, "left", {
    role: "member",
    payBy: null,
    shareEmail: false,
    shareEmailAt: null,
  });
  const left = [readId, ...(await memberLeft(db, read, actor.userId, "left", billing))];
  if (!keepWriting) await takeDownOwn(db, actor.userId, left);
  return left;
}

/**
 * A person leaving takes what they wrote with them: their posts in these reads show as taken down, and the notes they shared with
 * them become their own again. A discussion they started stays, with its title, for the people who answered in it.
 */
async function takeDownOwn(db: Db, userId: string, readIds: string[]) {
  const mine = db
    .select({ id: clubThreads.id })
    .from(clubThreads)
    .where(inArray(clubThreads.clubId, readIds));
  const posts = await db
    .update(clubPosts)
    .set({ isRemoved: true, removedAt: new Date(), removedBy: userId })
    .where(
      and(
        eq(clubPosts.authorId, userId),
        eq(clubPosts.isRemoved, false),
        inArray(clubPosts.threadId, mine),
      ),
    )
    .returning({ id: clubPosts.id, heldAt: clubPosts.heldAt });
  for (const post of posts) await forgetHeld(db, "club_post", post);
  // Each note leaves the read as well, so its keepsake, its year and the screen's queue stop holding it.
  const notes = and(eq(annotations.userId, userId), inArray(annotations.clubId, readIds));
  const held = await db
    .select({ id: annotations.id, heldAt: annotations.heldAt })
    .from(annotations)
    .where(and(notes, isNotNull(annotations.heldAt)));
  for (const note of held) await forgetHeld(db, "annotation", note);
  await db
    .update(annotations)
    .set({ visibility: "private", clubId: null, parentId: null, isPinned: false, heldAt: null })
    .where(notes);
}

async function waiting(db: Db, actor: EventActor, readId: string, targetUserId: string) {
  await requireModerator(db, readId, actor.userId);
  const target = await clubsRepo.getMembership(db, readId, targetUserId);
  if (!target || !membership.canApprove(target.status)) {
    throw domainErrors.conflict("That person is not waiting for a seat.");
  }
  return target;
}

/** Lets a waiting reader in: active in a free read; in a priced one, 72 hours to pay. */
export async function approveSeat(
  db: Db,
  actor: EventActor,
  readId: string,
  targetUserId: string,
  now = new Date(),
): Promise<Seat> {
  await waiting(db, actor, readId, targetUserId);
  // They are waiting, so the only thing in the way is a full read.
  const seat = await giveSeat(db, await requireClub(db, readId), targetUserId, now);
  if (!seat) throw domainErrors.readFull();
  return seat;
}

/** The seats a newcomer finds taken: a seat held for someone to pay counts, and while anyone waits, every seat does. */
async function takenWithLine(db: Db, read: Read, taken: number, now: Date): Promise<number> {
  if (read.maxMembers == null) return taken;
  const waiting = await clubsRepo.countWaitlisted(db, read.id);
  const held = await clubsRepo.countHeldSeats(db, read.id, now);
  return waiting > 0 ? Math.max(taken + held, read.maxMembers) : taken + held;
}

/** Refuses a seat paid for or given straight off, past a full read or its waiting line. One held for this person is theirs. */
export async function requireRoom(db: Db, read: Read, seat: Seat | null, now: Date): Promise<void> {
  if (seat?.status === "pending_payment" || read.maxMembers == null) return;
  const taken = await clubsRepo.countActiveMembers(db, read.id);
  if ((await takenWithLine(db, read, taken, now)) >= read.maxMembers) throw domainErrors.readFull();
}

/**
 * Seats a waiting person and tells them. Null when the read is full, seats held for people let in and still to pay included, or
 * when they are no longer waiting. `freed`: a seat opened and they were next in line.
 */
async function giveSeat(
  db: Db,
  read: Read,
  userId: string,
  now: Date,
  freed = false,
): Promise<Seat | null> {
  const status = membership.approvedStatus(!!read.priceCents && !isClass(read));
  const seat = await clubsRepo.setMemberStatus(
    db,
    read.id,
    userId,
    status,
    {
      joinedAt: status === "active" ? now : null,
      payBy:
        status === "pending_payment" ? new Date(now.getTime() + membership.APPROVED_PAY_MS) : null,
    },
    ["requested", "waitlisted"],
    seatsIn(read),
  );
  if (!seat) return null;
  if (status === "active") await memberJoined(db, read, userId, now);
  await emit(
    db,
    "club.member.approved",
    { userId },
    {
      clubId: read.id,
      clubName: read.name,
      isPrivate: read.visibility === "private",
      freed,
      toPay: status === "pending_payment",
    },
  );
  return seat as Seat;
}

/**
 * The waiting list moves up: in every running read with room, the person who has waited longest gets the seat and is told, then
 * the next, until it is full. Run by the five-minute job, so it follows a seat freed any way: someone left or was removed, a
 * payment lapsed or was refunded, or the leader raised the limit.
 */
export async function seatTheWaiting(db: Db, now = new Date()): Promise<number> {
  let seated = 0;
  const waiting = await clubsRepo.listWaitlisted(db);
  const readIds = [...new Set(waiting.map((w) => w.readId))];
  const spans = await readsRepo.chapterSpans(db, readIds);
  await each(
    "seat_waiting",
    readIds,
    (readId) => readId,
    async (readId) => {
      const read = await requireClub(db, readId);
      // A read that stopped taking readers, or whose leader now approves each one, seats nobody by itself.
      const state = readState(read, spans.get(readId), now.getTime());
      if (read.memberApproval || !isJoinable(read, state)) return;
      const inLine = waiting.filter((w) => w.readId === readId).map((w) => w.userId);
      const blocked = await blockedWithLeaders(db, inLine, readId);
      for (const userId of inLine) {
        // What joining asks of a person is asked again now: they keep their place in line until it holds.
        const may =
          !blocked.has(userId) &&
          (!read.adultsOnly || !!(await getProfileById(db, userId))?.adultConfirmedAt) &&
          (await readsRepo.countOpenReads(db, userId)).joined < JOINED_LIMIT;
        if (!may) continue;
        if (!(await giveSeat(db, read, userId, now, true))) return;
        seated += 1;
      }
    },
  );
  return seated;
}

/** Turns a waiting reader down: `left`, from which they may ask or pay again. */
export async function declineSeat(
  db: Db,
  actor: EventActor,
  readId: string,
  targetUserId: string,
): Promise<void> {
  await waiting(db, actor, readId, targetUserId);
  await clubsRepo.setMemberStatus(db, readId, targetUserId, "left");
}

export * from "./seat-moves";
