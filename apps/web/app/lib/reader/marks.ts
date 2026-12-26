// What is drawn over the page: the reader's own marks, other readers' and the popular passages, and which layers are on.
import type { HighlightColor } from "@foxing/core";
import type { BookNotes, ReadNote } from "@foxing/types";
import type { Locator } from "./locator";
import { pickKnown } from "./settings";

/** A note as the reader draws it: its position is a Readium locator. */
export type ReaderNote = Omit<ReadNote, "locator"> & { locator: Locator | null };

interface ReaderPopular {
  normalizedText: string;
  count: number;
  locator: Locator | null;
}

/** The server's layers as the reader uses them: the reader's own marks, their read's and close friends', and the answers under either. */
export function splitLayers(layers: BookNotes) {
  const mine = layers.mine as ReaderNote[];
  const shared = [...layers.leader, ...layers.group, ...layers.friends] as ReaderNote[];
  return {
    annotations: mine.filter((n) => !n.parentId),
    others: shared.filter((n) => !n.parentId),
    replies: [...shared, ...mine].filter((n) => n.parentId),
    talk: layers.talk,
    popular: layers.popular as ReaderPopular[],
  };
}

/**
 * What is drawn over the page: the reader's own notes, their read's (the leaders' and the group's), their close friends', and what
 * many readers marked.
 */
export type LayerState = { mine: boolean; read: boolean; friends: boolean; everyone: boolean };

const DEFAULT_LAYERS: LayerState = { mine: true, read: true, friends: true, everyone: false };

const fromFriend = (note: ReaderNote) => note.visibility === "friends";

/** How many marks each layer's chip counts; null for a layer there is none of: no seat in a read of this book, or no popular passage. */
/** How many notes each layer holds; null for a layer this reader has none of. `alone` is a book only they can open. */
export function layerCounts(
  others: ReaderNote[],
  popular: ReaderPopular[],
  inRead: boolean,
  alone = false,
) {
  const friends = others.filter(fromFriend).length;
  return {
    read: inRead ? others.length - friends : null,
    friends: alone ? null : friends,
    everyone: popular.length || null,
  };
}

export const LAYERS_KEY = "foxing.reader.layers";

export function parseLayers(raw: string | null): LayerState {
  return pickKnown(DEFAULT_LAYERS, raw);
}

/** The decorations to draw: the reader's own marks filled, their read's and their close friends' underlined. */
export function highlightSpecs(mine: ReaderNote[], others: ReaderNote[], layerState: LayerState) {
  const specs = (notes: ReaderNote[], ownership: "mine" | "other") =>
    notes
      .filter((a) => (a.type === "highlight" || a.type === "note") && a.locator && !a.parentId)
      .map((a) => ({
        id: a.id,
        locator: a.locator as Locator,
        color: (a.color as HighlightColor) ?? "amber",
        hasNote: !!a.body?.trim(),
        ownership,
      }));
  return [
    ...(layerState.mine ? specs(mine, "mine" as const) : []),
    ...specs(
      others.filter((a) => (fromFriend(a) ? layerState.friends : layerState.read)),
      "other" as const,
    ),
  ];
}

export function popularSpecs(popular: ReaderPopular[], layerState: LayerState) {
  return layerState.everyone
    ? popular
        .filter((p) => p.locator)
        .map((p, i) => ({ id: `popular-${i}`, locator: p.locator as Locator }))
    : [];
}
