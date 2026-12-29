// A writer's page: the page itself with its membership, the releases on it, who the writer recommends, and the follower emails shared
// with them. The membership is a monthly seat on the page's row, joined and paid for as any seat is (seats.ts, orders.ts). What the page
// opens of a release is writer-page.ts, asked by the gate.
import { and, eq, inArray, ne } from "drizzle-orm";
import type { z } from "zod";
import { notInList } from "@dustinedwards/site-runtime/d1";
import type { Db } from "../db";
import type { EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { getProfileById } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import { blockedPair } from "../repositories/safety";
import { bookRights, books, clubs, follows, profiles, writerRecommendations } from "../schema";
import type { releasePageInput, writerPageInput } from "../validators/writers";
import type { SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { editableRelease } from "./release-books";
import { SELECT_FIRST } from "./reads";
import { assertAllowed } from "./word-filter";
import { pageChapters } from "./writer-page";

export async function writerRow(db: Db, writerId: string): Promise<clubsRepo.Club | null> {
  const [row] = await db
    .select()
    .from(clubs)
    .where(and(eq(clubs.creatorId, writerId), eq(clubs.isWriter, true)));
  return row ?? null;
}

/**
 * Makes or changes the writer's page. A closed page (`isOpen` false) is out of the lists and opens nothing to a visitor; its members
 * keep what they pay for. Taking the price away ends the membership: nobody new joins, and each member is charged no more and reads on
 * to the end of the month they paid for.
 */
export async function saveWriterPage(
  db: Db,
  actor: EventActor,
  input: z.infer<typeof writerPageInput>,
  billing: SeatBilling,
): Promise<clubsRepo.Club> {
  assertAllowed(input.about);
  const profile = await getProfileById(db, actor.userId);
  if (!profile) throw domainErrors.notFound("Set up your profile first.");
  const priceCents = input.price?.cents ?? null;
  if ((priceCents || input.adultsOnly) && !profile.adultConfirmedAt)
    throw domainErrors.adultRequired();
  if (priceCents && !(await billing.payoutsEnabled(actor.userId)))
    throw domainErrors.payoutsRequired("Set up payouts before you offer a membership.");
  const name = profile.displayName ?? profile.username;
  const before =
    (await writerRow(db, actor.userId)) ??
    (await clubsRepo.createClub(db, actor.userId, {
      name,
      visibility: "private",
      publishedAt: new Date(),
      isWriter: true,
    }));
  // Stripe first: a membership it could not stop charging for has not ended, and is asked again.
  if (before.priceCents && !priceCents) await billing.closeReadBilling(before.id, "ending");
  const saved = await clubsRepo.updateClub(db, before.id, {
    name,
    description: input.about?.trim() || null,
    adultsOnly: input.adultsOnly,
    visibility: input.isOpen ? "public" : "private",
    priceCents,
    currency: priceCents ? "usd" : null,
    priceKind: priceCents ? "monthly" : null,
  });
  // The page went between the read and the write. Saying so beats handing back the old page as if it were saved,
  // with a price whose billing may just have been stopped.
  if (!saved) throw domainErrors.notFound("Your page is no longer there. Open it again.");
  return saved;
}

/** An admin closes a page: memberships end with their unused days back, and nothing on it is read or sold until its writer puts it back. */
export async function closePageAsAdmin(
  db: Db,
  bookId: string,
  billing: Pick<SeatBilling, "closeReadBilling">,
): Promise<boolean> {
  const [release] = await db
    .select({ addedBy: books.addedBy })
    .from(books)
    .where(and(eq(books.id, bookId), eq(books.sourceType, "release")));
  const writerId = release?.addedBy;
  const page = writerId ? await writerRow(db, writerId) : null;
  if (!writerId || !page) return false;
  await billing.closeReadBilling(page.id, "canceled");
  await clubsRepo.updateClub(db, page.id, {
    visibility: "private",
    priceCents: null,
    currency: null,
    priceKind: null,
  });
  await db
    .update(books)
    .set({ freeChapters: null, freeAfterDays: null, priceCents: null, openToClubs: false })
    .where(and(eq(books.addedBy, writerId), eq(books.sourceType, "release")));
  return true;
}

async function requirePage(db: Db, writerId: string): Promise<clubsRepo.Club> {
  const page = await writerRow(db, writerId);
  if (!page) throw domainErrors.conflict("Set up your writer's page first.");
  return page;
}

/**
 * Puts a release on the writer's page, or changes how it opens there: how many first chapters are free, when the rest become free,
 * the day each chapter opens to members, and the price of the finished book. A chapter that has opened keeps its day.
 */
export async function setReleasePage(
  db: Db,
  userId: string,
  bookId: string,
  input: z.infer<typeof releasePageInput>,
  payoutsEnabled: SeatBilling["payoutsEnabled"],
  now = new Date(),
): Promise<void> {
  const book = await editableRelease(db, userId, bookId);
  const page = await requirePage(db, userId);
  if (book.withdrawnAt) throw domainErrors.conflict("You withdrew this book.");
  assertAllowed(book.title, book.description);
  const [rights] = await db.select().from(bookRights).where(eq(bookRights.bookId, bookId));
  if (!rights?.notInSelectAt) throw domainErrors.validation(SELECT_FIRST);

  const { priceCents } = input;
  if (priceCents && !(await payoutsEnabled(userId)))
    throw domainErrors.payoutsRequired("Set up payouts before you sell the book.");
  const planned = new Map(input.chapters.map((c) => [c.chapterId, c.opensAt]));
  const chapters = (await pageChapters(db, page.id, [book])).get(bookId) ?? [];
  if ([...planned.keys()].some((id) => !chapters.some((c) => c.chapterId === id)))
    throw domainErrors.validation("List this book's own chapters.");
  if (priceCents && !(chapters.length > 0 && chapters.every((c) => c.isReady)))
    throw domainErrors.conflict("Finish every chapter before you sell the book.");
  const rows = chapters.flatMap((c) => {
    const opened = c.opensAt && c.opensAt <= now ? c.opensAt : null;
    const at = planned.get(c.chapterId);
    // A day already past means now: nobody is told a chapter opened before they could read it.
    const opensAt = opened ?? (at ? new Date(Math.max(at, now.getTime())) : null);
    return opensAt ? [{ chapterId: c.chapterId, opensAt }] : [];
  });
  // The days and the price in one write: a book is never on the page at a price with no chapter days, or the other way round.
  await readsRepo.writeSchedule(db, page.id, rows, bookId, [
    db
      .update(books)
      .set({
        freeChapters: input.freeChapters,
        freeAfterDays: input.freeAfterDays,
        priceCents,
        updatedAt: now,
      })
      .where(eq(books.id, bookId)),
  ]);
}

/** Off the page: closed there to everyone but its buyers, members too, until it is put back. Its chapters keep their days. */
export async function takeOffPage(db: Db, userId: string, bookId: string): Promise<void> {
  await editableRelease(db, userId, bookId);
  await db
    .update(books)
    .set({
      freeChapters: null,
      freeAfterDays: null,
      priceCents: null,
      openToClubs: false,
      updatedAt: new Date(),
    })
    .where(eq(books.id, bookId));
}

/** The writers this one sends readers to, in order. Each has an open page, and no block stands between the two. */
export async function setRecommendations(
  db: Db,
  writerId: string,
  usernames: string[],
): Promise<void> {
  await requirePage(db, writerId);
  const names = [...new Set(usernames)];
  const found = await db
    .select({ id: clubs.creatorId, username: profiles.username })
    .from(clubs)
    .innerJoin(profiles, eq(profiles.id, clubs.creatorId))
    .where(
      and(
        inArray(profiles.username, names),
        ne(clubs.creatorId, writerId),
        eq(clubs.isWriter, true),
        eq(clubs.visibility, "public"),
      ),
    );
  const wanted: string[] = [];
  for (const name of names) {
    const id = found.find((f) => f.username === name)?.id;
    if (!id || (await blockedPair(db, writerId, id)))
      throw domainErrors.notFound(`${name} has no writer's page here.`);
    wanted.push(id);
  }
  const values = wanted.map((recommendedId, position) => ({ writerId, recommendedId, position }));
  // One write, so a fault part way leaves the list as it was and not half of the new one.
  await db.batch([
    db
      .delete(writerRecommendations)
      .where(
        and(
          eq(writerRecommendations.writerId, writerId),
          notInList(writerRecommendations.recommendedId, wanted),
        ),
      ),
    ...values.map((row) =>
      db
        .insert(writerRecommendations)
        .values(row)
        .onConflictDoUpdate({
          target: [writerRecommendations.writerId, writerRecommendations.recommendedId],
          set: { position: row.position },
        }),
    ),
  ]);
}

/** A follower gives the writer their email, or takes it back. Theirs alone to choose, and only once they have confirmed they are 18. */
export async function shareFollowerEmail(
  db: Db,
  followerId: string,
  writerId: string,
  share: boolean,
): Promise<void> {
  if (share && !(await getProfileById(db, followerId))?.adultConfirmedAt)
    throw domainErrors.adultRequired();
  if (share && !(await writerRow(db, writerId)))
    throw domainErrors.notFound("That writer has no page here.");
  const changed = await db
    .update(follows)
    .set({ shareEmail: share, shareEmailAt: share ? new Date() : null })
    .where(and(eq(follows.followerId, followerId), eq(follows.followingId, writerId)))
    .returning({ id: follows.followerId });
  if (share && changed.length === 0) throw domainErrors.conflict("Follow the writer first.");
}
