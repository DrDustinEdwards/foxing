import type * as W from "@foxing/types";

/**
 * The notes at the book's passages: with a read, the leaders', the group's, and the reader's own shared with it (their notes for the
 * book come from every read); and those of the reader's close friends. A bare shared highlight has nothing to show.
 */
export function passageNotes(layers: W.BookNotes | undefined, readId: string | null): W.ReadNote[] {
  if (!layers) return [];
  const shared = [
    ...(readId
      ? [...layers.leader, ...layers.group, ...layers.mine.filter((m) => m.readId === readId)]
      : []),
    ...layers.friends,
  ];
  const byId = new Map(
    shared.filter((n) => !n.parentId && n.locator && n.body).map((n) => [n.id, n]),
  );
  return [...byId.values()];
}
