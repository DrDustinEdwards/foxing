// "For you" on the Clubs and Reads pages, and the readers who started a book this week. The lists are made the same way for a club
// and for a read; each page passes how its own cards are built.
import type * as W from "@foxing/types";
import type { Db } from "../db";
import { isActiveMember } from "../domain/membership";
import * as finder from "../repositories/club-finder";
import * as clubsRepo from "../repositories/clubs";
import { getProfileSummaries } from "../repositories/profiles";
import { readCards } from "./reads";

const FOR_YOU = 6;

export async function forYou<Card>(
  db: Db,
  userId: string,
  kind: finder.FindKind,
  cards: (rows: clubsRepo.Club[]) => Promise<Card[]>,
  /** The card is still reading one of these books. */
  reading: (card: Card, bookIds: Set<string>) => boolean,
): Promise<W.ForYou<Card>> {
  const [shelf, friends] = await Promise.all([
    finder.onShelf(db, userId, kind, FOR_YOU * 2),
    finder.withFriends(db, userId, kind, FOR_YOU),
  ]);
  const [shelfCards, friendCards, people] = await Promise.all([
    cards(shelf.rows),
    cards(friends.map((f) => f.row)),
    getProfileSummaries(
      db,
      friends.flatMap((f) => f.friendIds),
    ),
  ]);
  return {
    shelf: shelfCards.filter((card) => reading(card, shelf.bookIds)).slice(0, FOR_YOU),
    friends: friendCards.map((card, i) => ({
      ...card,
      friends: friends[i].friendIds.flatMap((id) => people.get(id) ?? []),
    })),
  };
}

/** GET /books/:id/together. */
export async function readTogether(
  db: Db,
  bookId: string,
  userId: string,
  now = new Date(),
): Promise<W.ReadTogether> {
  const [started, reads] = await Promise.all([
    finder.startedThisWeek(db, bookId, userId, now),
    finder.weekReads(db, bookId, now),
  ]);
  const [cards, seats] = await Promise.all([
    readCards(db, reads, now.getTime()),
    Promise.all(reads.map((r) => clubsRepo.getMembership(db, r.id, userId))),
  ]);
  const mine = seats.findIndex((s) => !!s && isActiveMember(s.status));
  if (mine >= 0) return { started, read: cards[mine], mine: true };
  // A read the person left or was removed from is not offered again.
  const open = cards.find((card, i) => !seats[i] && card.canJoin && !card.full);
  return { started, read: open ?? null, mine: false };
}
