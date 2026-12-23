// A reader's rating of a read's book, shared with the read or kept to themselves. It is the reader's own diary entry for the book
// (the latest one, or a new one); sharing only marks which read may see it. views/read-progress.ts readRatings shows them.
import type * as W from "@foxing/types";
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import type { EventActor } from "../events";
import * as diaryRepo from "../repositories/diary";
import { clubs } from "../schema";
import { requireActive } from "./club-guards";
import { createEntry, updateEntry } from "./diary";
import { domainErrors } from "./errors";

export async function shareRating(
  db: Db,
  actor: EventActor,
  readId: string,
  input: W.ShareRatingInput,
): Promise<void> {
  await requireActive(db, readId, actor.userId);
  const [read] = await db
    .select({ bookId: clubs.currentBookId })
    .from(clubs)
    .where(eq(clubs.id, readId));
  if (!read?.bookId) throw domainErrors.validation("There is no book here to rate.");
  const latest = await diaryRepo.latestEntryForBook(db, actor.userId, read.bookId);
  // Taking it back leaves a rating shared with another read where it is.
  const clubId = input.share ? readId : latest?.clubId === readId ? null : latest?.clubId;
  const rating = { ratingHalf: input.ratingHalf, clubId };
  if (latest) await updateEntry(db, actor, latest.id, rating);
  else await createEntry(db, actor, { bookId: read.bookId, ...rating });
}
