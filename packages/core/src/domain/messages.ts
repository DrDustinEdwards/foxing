// One-to-one messages. Two readers may write to each other only when both are 18 or older, both have turned messages on, neither
// has blocked the other, and they share a club or a read. The first message is a request: the other reader accepts it, declines it,
// or answers it, which accepts it. Words only. Each message passes the word filter and then the screen, which holds a doubtful one
// for a person (domain/screen.ts); nobody at Foxing reads a message that is neither held nor reported.
import type * as W from "@foxing/types";
import { decodeCursor, encodeCursor, olderThan } from "@dustinedwards/site-runtime/d1";
import { and, desc, eq, gt, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Db } from "../db";
import { emit, type EventActor } from "../events";
import { getProfileById, getProfileSummaries } from "../repositories/profiles";
import { forgetHeld, hasBlocked, notHeld } from "../repositories/safety";
import { blocks, clubMembers, clubs, conversations, messages, profiles } from "../schema";
import { domainErrors } from "./errors";
import { queueHeld, screenMessage } from "./screen";
import { assertAllowed } from "./word-filter";

type Conversation = typeof conversations.$inferSelect;

const PAGE = 50;
/** Requests one reader may send in a day that have not been accepted: enough for a new club, too few to canvass one. */
const REQUESTS_A_DAY = 10;
const DAY_MS = 86_400_000;
/** The messages before a reported one that go to the admin with it. */
const REPORT_CONTEXT = 5;
const DELETED = "Deleted by its sender.";

const pairOf = (a: string, b: string) => (a < b ? ([a, b] as const) : ([b, a] as const));
const otherOf = (c: Conversation, me: string) => (c.userA === me ? c.userB : c.userA);
const seenBy = (c: Conversation, me: string) => (c.userA === me ? c.seenA : c.seenB);

/** 18 or older by the reader's own word, and not marked under 18 by a phone's app store. */
const isAdult = (p: typeof profiles.$inferSelect) => !!p.adultConfirmedAt && !p.storeUnder18At;
const takes = (p: typeof profiles.$inferSelect | null) =>
  !!p && isAdult(p) && !!p.messagesOnAt && !p.isSuspended;

const eitherBlocked = async (db: Db, a: string, b: string) =>
  (await hasBlocked(db, a, b)) || (await hasBlocked(db, b, a));

/** Seats both hold in one club or read that is open now. A book's forum seats nobody, so it never counts. */
async function share(db: Db, a: string, b: string): Promise<boolean> {
  const theirs = alias(clubMembers, "theirs");
  const [row] = await db
    .select({ x: sql<number>`1` })
    .from(clubMembers)
    .innerJoin(theirs, eq(theirs.clubId, clubMembers.clubId))
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, a),
        eq(theirs.userId, b),
        or(eq(clubs.isWriter, false), eq(clubs.creatorId, a), eq(clubs.creatorId, b)),
        eq(clubMembers.status, "active"),
        eq(theirs.status, "active"),
        isNotNull(clubs.publishedAt),
      ),
    )
    .limit(1);
  return !!row;
}

async function between(db: Db, a: string, b: string): Promise<Conversation | null> {
  const [userA, userB] = pairOf(a, b);
  const [row] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.userA, userA), eq(conversations.userB, userB)));
  return row ?? null;
}

/** Why `me` cannot write to `otherId` now. The other reader's side is one answer, "them", whatever the cause. */
async function barTo(
  db: Db,
  me: string,
  otherId: string,
  conversation: Conversation | null,
): Promise<W.MessageBar | null> {
  const mine = await getProfileById(db, me);
  if (!mine || !isAdult(mine)) return "adult";
  if (!mine.messagesOnAt) return "off";
  if (!takes(await getProfileById(db, otherId)) || (await eitherBlocked(db, me, otherId)))
    return "them";
  if (!(await share(db, me, otherId))) return "apart";
  // A request waits for its answer. One that was declined waits for good: its sender is never told.
  if (conversation && !conversation.acceptedAt && conversation.requestedBy === me) return "waiting";
  return null;
}

const BARRED: Record<W.MessageBar, () => Error> = {
  adult: () => domainErrors.adultRequired(),
  off: () => domainErrors.forbidden("Turn messages on first."),
  them: () => domainErrors.forbidden("This reader does not take messages."),
  apart: () =>
    domainErrors.forbidden("You can message only a reader who shares a club or a read with you."),
  waiting: () => domainErrors.conflict("Your request has not been answered yet."),
};

/** Messages on or off for this reader. On is also their yes to the screen reading what they send, which the switch says. */
export async function setMessagesOn(db: Db, userId: string, on: boolean): Promise<void> {
  const profile = await getProfileById(db, userId);
  if (!profile) throw domainErrors.notFound();
  if (on && !isAdult(profile)) throw domainErrors.adultRequired();
  if (on === !!profile.messagesOnAt) return;
  await db
    .update(profiles)
    .set({ messagesOnAt: on ? new Date() : null })
    .where(eq(profiles.id, userId));
}

const conversationState = (c: Conversation, me: string): W.ConversationState =>
  c.acceptedAt ? "open" : c.requestedBy === me ? "request_out" : "request_in";

/** What the other reader has written that this one can see: not held, not deleted. */
const fromOther = (me: string) =>
  and(ne(messages.senderId, me), isNull(messages.heldAt), isNull(messages.removedAt));

async function items(db: Db, me: string, rows: Conversation[]): Promise<W.ConversationItem[]> {
  const people = await getProfileSummaries(
    db,
    rows.map((c) => otherOf(c, me)),
  );
  return Promise.all(
    rows.map(async (c) => {
      const seen = seenBy(c, me);
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)` })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, c.id),
            fromOther(me),
            seen ? gt(messages.createdAt, seen) : undefined,
          ),
        );
      return {
        id: c.id,
        with: people.get(otherOf(c, me)) ?? null,
        state: conversationState(c, me),
        unread: n,
        lastMessageAt: c.lastMessageAt.getTime(),
      };
    }),
  );
}

/**
 * The reader's conversations, newest first. Left out: one with a reader blocked either way, a request this reader declined, and a
 * request whose only message the screen is still holding.
 */
export async function listConversations(
  db: Db,
  me: string,
  cursor?: string | null,
): Promise<W.MessagesPage> {
  const profile = await getProfileById(db, me);
  if (!profile) throw domainErrors.notFound();
  const after = decodeCursor(cursor);
  const other = sql`case when ${conversations.userA} = ${me} then ${conversations.userB} else ${conversations.userA} end`;
  const rows = await db
    .select()
    .from(conversations)
    .where(
      and(
        or(eq(conversations.userA, me), eq(conversations.userB, me)),
        sql`not exists (select 1 from ${blocks} where (${blocks.blockerId} = ${me} and ${blocks.blockedId} = ${other}) or (${blocks.blockedId} = ${me} and ${blocks.blockerId} = ${other}))`,
        or(
          isNotNull(conversations.acceptedAt),
          eq(conversations.requestedBy, me),
          and(
            isNull(conversations.declinedAt),
            sql`exists (select 1 from ${messages} where ${messages.conversationId} = ${conversations.id} and ${messages.heldAt} is null and ${messages.removedAt} is null)`,
          ),
        ),
        after
          ? olderThan(conversations.lastMessageAt, conversations.id, new Date(after.at), after.id)
          : undefined,
      ),
    )
    .orderBy(desc(conversations.lastMessageAt), desc(conversations.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return {
    on: !!profile.messagesOnAt && isAdult(profile),
    adult: isAdult(profile),
    conversations: await items(db, me, page),
    nextCursor: rows.length > PAGE ? encodeCursor(last.lastMessageAt.getTime(), last.id) : null,
  };
}

async function mine(db: Db, me: string, id: string): Promise<Conversation> {
  const [row] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (
    !row ||
    (row.userA !== me && row.userB !== me) ||
    (await eitherBlocked(db, row.userA, row.userB))
  )
    throw domainErrors.notFound("Conversation not found.");
  return row;
}

/** One conversation with a page of its messages, newest first. Opening its first page marks it read. */
export async function openConversation(
  db: Db,
  me: string,
  id: string,
  cursor?: string | null,
): Promise<W.ConversationPage> {
  const conversation = await mine(db, me, id);
  const after = decodeCursor(cursor);
  const rows = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, id),
        isNull(messages.removedAt),
        notHeld(messages.heldAt, messages.senderId, me),
        after
          ? olderThan(messages.createdAt, messages.id, new Date(after.at), after.id)
          : undefined,
      ),
    )
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  const [item] = await items(db, me, [conversation]);
  if (!after)
    await db
      .update(conversations)
      .set(conversation.userA === me ? { seenA: new Date() } : { seenB: new Date() })
      .where(eq(conversations.id, id));
  return {
    conversation: { ...item, unread: after ? item.unread : 0 },
    bar: await barTo(db, me, otherOf(conversation, me), conversation),
    messages: page.map((m) => ({
      id: m.id,
      mine: m.senderId === me,
      body: m.body,
      createdAt: m.createdAt.getTime(),
      ...(m.heldAt ? { held: true as const } : {}),
    })),
    nextCursor: rows.length > PAGE ? encodeCursor(last.createdAt.getTime(), last.id) : null,
  };
}

/** Whether the reader can write to that person, for a "Message" button beside their name. */
export async function messageWith(db: Db, me: string, userId: string): Promise<W.MessageWith> {
  const person = (await getProfileSummaries(db, [userId])).get(userId);
  if (!person || userId === me || (await eitherBlocked(db, me, userId)))
    throw domainErrors.notFound("Reader not found.");
  const conversation = await between(db, me, userId);
  return {
    person,
    bar: await barTo(db, me, userId, conversation),
    // A request this reader declined is theirs to begin again, as a new first message.
    conversationId:
      conversation?.declinedAt && conversation.requestedBy !== me
        ? null
        : (conversation?.id ?? null),
  };
}

/** The readers this one shares a club or a read with who take messages, by name. */
export async function messagePeople(db: Db, me: string): Promise<W.MessagePeople> {
  const theirs = alias(clubMembers, "theirs");
  const rows = await db
    .selectDistinct({ id: theirs.userId })
    .from(clubMembers)
    .innerJoin(theirs, eq(theirs.clubId, clubMembers.clubId))
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .innerJoin(profiles, eq(profiles.id, theirs.userId))
    .where(
      and(
        eq(clubMembers.userId, me),
        ne(theirs.userId, me),
        or(eq(clubs.isWriter, false), eq(clubs.creatorId, me), eq(clubs.creatorId, theirs.userId)),
        eq(clubMembers.status, "active"),
        eq(theirs.status, "active"),
        isNotNull(clubs.publishedAt),
        isNotNull(profiles.messagesOnAt),
        isNotNull(profiles.adultConfirmedAt),
        isNull(profiles.storeUnder18At),
        eq(profiles.isSuspended, false),
        sql`not exists (select 1 from ${blocks} where (${blocks.blockerId} = ${me} and ${blocks.blockedId} = ${theirs.userId}) or (${blocks.blockedId} = ${me} and ${blocks.blockerId} = ${theirs.userId}))`,
      ),
    )
    .limit(200);
  const people = [
    ...(
      await getProfileSummaries(
        db,
        rows.map((r) => r.id),
      )
    ).values(),
  ];
  const name = (p: W.ProfileSummary) => (p.displayName ?? p.username).toLowerCase();
  return { people: people.sort((a, b) => name(a).localeCompare(name(b))) };
}

/**
 * Writes to a reader. With no conversation between the two it is a request; in one the other reader asked for, it is the yes.
 * A message the screen holds is kept for its sender alone and tells nobody.
 */
export async function sendMessage(
  db: Db,
  actor: EventActor,
  toUserId: string,
  body: string,
): Promise<{ conversationId: string; message: W.MessageItem }> {
  const me = actor.userId;
  if (toUserId === me) throw domainErrors.validation("You cannot message yourself.");
  assertAllowed(body);
  let conversation = await between(db, me, toUserId);
  const bar = await barTo(db, me, toUserId, conversation);
  if (bar) throw BARRED[bar]();
  const now = new Date();
  if (!conversation) {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)` })
      .from(conversations)
      .where(
        and(
          eq(conversations.requestedBy, me),
          isNull(conversations.acceptedAt),
          gt(conversations.createdAt, new Date(now.getTime() - DAY_MS)),
        ),
      );
    if (n >= REQUESTS_A_DAY)
      throw domainErrors.quota("You have sent as many message requests as one day allows.");
    const [userA, userB] = pairOf(me, toUserId);
    // Two first messages at once make one conversation: the second finds the first's row.
    await db
      .insert(conversations)
      .values({ userA, userB, requestedBy: me, lastMessageAt: now })
      .onConflictDoNothing();
    conversation = await between(db, me, toUserId);
    if (!conversation) throw domainErrors.conflict("Try that again.");
  }
  // Answering a request accepts it, and so does writing again to a reader whose request was declined.
  const answering = !conversation.acceptedAt && conversation.requestedBy !== me;

  const hold = await screenMessage(actor.screen, body);
  const [row] = await db
    .insert(messages)
    .values({ conversationId: conversation.id, senderId: me, body, heldAt: hold?.at })
    .returning();
  await db
    .update(conversations)
    .set({
      lastMessageAt: now,
      ...(conversation.userA === me ? { seenA: now } : { seenB: now }),
      ...(answering && { acceptedAt: now, declinedAt: null }),
    })
    .where(eq(conversations.id, conversation.id));
  await queueHeld(db, me, hold, { type: "message", id: row.id, readId: null, text: body });
  if (!hold)
    await tell(db, actor, conversation.id, toUserId, !!conversation.acceptedAt || answering, now);
  return {
    conversationId: conversation.id,
    message: {
      id: row.id,
      mine: true,
      body,
      createdAt: row.createdAt.getTime(),
      ...(hold ? { held: true as const } : {}),
    },
  };
}

/** The notice of a message: who wrote, never what (events/message-notices.ts). */
async function tell(
  db: Db,
  actor: EventActor,
  conversationId: string,
  toUserId: string,
  open: boolean,
  at: Date,
) {
  const from = await getProfileById(db, actor.userId);
  await emit(db, open ? "message.sent" : "message.requested", actor, {
    toUserId,
    fromName: from?.displayName ?? from?.username ?? "A reader",
    conversationId,
    sentAtMs: at.getTime(),
  });
}

/** A person let a held message through: the reader it was sent to is told now, as if it had just been sent. */
export async function tellReleased(db: Db, messageId: string): Promise<void> {
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!message || message.heldAt || message.removedAt) return;
  const [conversation] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, message.conversationId));
  if (!conversation || (await eitherBlocked(db, conversation.userA, conversation.userB))) return;
  await tell(
    db,
    { userId: message.senderId },
    conversation.id,
    otherOf(conversation, message.senderId),
    !!conversation.acceptedAt,
    new Date(),
  );
}

/** Another message in a conversation the reader is part of. */
export async function reply(db: Db, actor: EventActor, conversationId: string, body: string) {
  const conversation = await mine(db, actor.userId, conversationId);
  return sendMessage(db, actor, otherOf(conversation, actor.userId), body);
}

/** The reader a request was sent to says yes, or no. A no is not told to its sender, and a later yes undoes it. */
export async function answerRequest(
  db: Db,
  me: string,
  conversationId: string,
  accept: boolean,
): Promise<void> {
  const conversation = await mine(db, me, conversationId);
  if (conversation.acceptedAt || conversation.requestedBy === me)
    throw domainErrors.conflict("There is no request here to answer.");
  if (accept) {
    // Saying yes is open only to a reader who could write back.
    const bar = await barTo(db, me, otherOf(conversation, me), null);
    if (bar) throw BARRED[bar]();
  }
  await db
    .update(conversations)
    .set(accept ? { acceptedAt: new Date(), declinedAt: null } : { declinedAt: new Date() })
    .where(eq(conversations.id, conversationId));
}

/** The sender takes their own message back. A report already made keeps its words. */
export async function removeMessage(db: Db, me: string, messageId: string): Promise<void> {
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!message || message.senderId !== me || message.removedAt)
    throw domainErrors.notFound("Message not found.");
  await db
    .update(messages)
    .set({ removedAt: new Date(), removedBy: me, removedReason: DELETED })
    .where(eq(messages.id, messageId));
  await forgetHeld(db, "message", message);
}

/**
 * What a report of a message keeps for the admin: the message and the few before it, each with who wrote it. Null unless the
 * reporter is the reader it was sent to. Kept on the report, so it outlasts the message and both accounts.
 */
export async function messageForReport(
  db: Db,
  reporterId: string,
  messageId: string,
): Promise<string | null> {
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!message || message.senderId === reporterId) return null;
  const [conversation] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, message.conversationId));
  if (!conversation || (conversation.userA !== reporterId && conversation.userB !== reporterId))
    return null;
  const before = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversation.id),
        lt(messages.createdAt, message.createdAt),
        isNull(messages.removedAt),
        isNull(messages.heldAt),
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(REPORT_CONTEXT);
  const who = (m: typeof message) => (m.senderId === reporterId ? "Reporter" : "Reported");
  return [
    ...before.reverse().map((m) => `${who(m)}: ${m.body}`),
    `${who(message)} (the reported message): ${message.body}`,
  ].join("\n\n");
}
