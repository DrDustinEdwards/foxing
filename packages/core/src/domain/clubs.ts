// The club screens' own writes (a club made and edited the old way) and a read's threads and posts: authorization, event emission
// and the choice of what to fan out live, in core, never in a client or the Durable Object. Reads are reads.ts, seats seats.ts. Each write commits to D1, emits, and returns any `live` message for the API to relay to ClubRoom AFTER it
// returns: D1 first, then notify.
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import type { ClubMemberRole } from "../enums";
import type { EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { books } from "../schema";
import { requireClub, requireModerator, type SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { assertAllowed } from "./word-filter";
import * as membership from "./membership";

export async function createClub(
  db: Db,
  creatorId: string,
  input: Parameters<typeof clubsRepo.createClub>[2],
): Promise<clubsRepo.Club> {
  assertAllowed(input.name, input.description, input.readingPace, ...(input.genreTags ?? []));
  // The club screens have no draft: a club made there is published as it is made.
  return clubsRepo.createClub(db, creatorId, { ...input, publishedAt: new Date() });
}

export async function updateClub(
  db: Db,
  actor: EventActor,
  clubId: string,
  patch: {
    name?: string;
    description?: string | null;
    coverUrl?: string | null;
    visibility?: string;
    memberApproval?: boolean;
    maxMembers?: number | null;
    readingPace?: string | null;
    chaptersPerWeek?: number | null;
    genreTags?: string[] | null;
    currentBookId?: string | null;
  },
): Promise<clubsRepo.Club> {
  await requireModerator(db, clubId, actor.userId);
  assertAllowed(patch.name, patch.description, patch.readingPace, ...(patch.genreTags ?? []));
  const { currentBookId, ...rest } = patch;
  if (currentBookId !== undefined && currentBookId !== null) {
    const [exists] = await db
      .select({ id: books.id })
      .from(books)
      .where(eq(books.id, currentBookId));
    if (!exists) throw domainErrors.notFound("Book not found.");
    await clubsRepo.setCurrentBook(db, clubId, currentBookId);
  }
  if (currentBookId === null) await clubsRepo.setCurrentBook(db, clubId, null);
  const updated = await clubsRepo.updateClub(db, clubId, rest);
  if (!updated) throw domainErrors.notFound("Club not found.");
  return updated;
}

export async function deleteClub(
  db: Db,
  actor: EventActor,
  clubId: string,
  billing: SeatBilling,
): Promise<void> {
  const club = await requireClub(db, clubId);
  if (club.creatorId !== actor.userId) {
    throw domainErrors.forbidden("Only the club creator can delete it.");
  }
  if (club.publishedAt && club.priceCents && !club.cancelledAt) {
    throw domainErrors.conflict("A read with a price can only be finished or canceled.");
  }
  // An explicit creator action on their own club. Deleting an account instead hands the
  // club to another member (deleteAccount in account.ts).
  // Whatever its price is now, an order it once took is refunded and stopped before its rows go.
  await billing.closeReadBilling(clubId, "canceled");
  await clubsRepo.deleteClub(db, clubId);
}

export function canModerateRole(role: string | null | undefined): boolean {
  return membership.canModerate(role as ClubMemberRole);
}
