// "Read together": the readers who start the same book in the same week share one open read. The first of them to ask makes it (free,
// at each reader's own pace, anyone may walk in) and leads it; the rest take a seat in it.
import type { Db } from "../db";
import type { EventActor } from "../events/emitter";
import * as finder from "../repositories/club-finder";
import { type Club, deleteClub } from "../repositories/clubs";
import type { books } from "../schema";
import { readTogether as weekOf } from "../views/finding";
import { scheduleWholeBook } from "./book-clubs";
import { ensureChapters } from "./chapters";
import type { SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { createRead, publishNeeds, requirePublishable } from "./reads";
import { joinRead } from "./seats";

export async function readTogether(
  db: Db,
  actor: EventActor,
  book: typeof books.$inferSelect,
  timezone: string,
  opts: { billing: SeatBilling; bucket?: R2Bucket },
  now = new Date(),
): Promise<Pick<Club, "id" | "slug">> {
  const week = await weekOf(db, book.id, actor.userId, now);
  if (week.read) {
    if (!week.mine) await joinRead(db, actor, week.read.id, {}, { now });
    return week.read;
  }
  // Asked first: a book whose chapters cannot be read yet must not leave a draft behind.
  if (!(await ensureChapters(db, opts.bucket, book)).some((c) => c.isBody))
    throw domainErrors.validation("This book has no chapters to read together yet.");
  const known = (await finder.weekReads(db, book.id, now, 1000)).map((r) => r.id);
  const read = await createRead(db, actor, {
    title: `${book.title}, read together`.slice(0, 120),
    bookId: book.id,
    visibility: "public",
    selfPaced: true,
    timezone,
  });
  let published: Club | undefined;
  try {
    await scheduleWholeBook(db, opts.bucket, read.id, book);
    requirePublishable(await publishNeeds(db, read, opts.billing));
    published = await finder.publishAsWeekRead(db, { id: read.id, bookId: book.id }, known, now);
  } finally {
    if (!published) await deleteClub(db, read.id);
  }
  // Another reader's was first: this one takes a seat in it.
  return published ?? readTogether(db, actor, book, timezone, opts, now);
}
