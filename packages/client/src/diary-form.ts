// The diary entry's form, for the website and the phone: its fields, its words, and what it saves. Each app only draws it.
// Its own entry, outside the barrel.
import { AUDIENCE_LABELS, type DiaryEntry, type Visibility } from "@foxing/types";
import { useState } from "react";
import { useCreateDiaryEntry, useUpdateDiaryEntry } from "./social";

export type DiaryFields = Pick<DiaryEntry, "ratingHalf" | "containsSpoilers" | "visibility"> & {
  review: string;
};
/** An entry already written, as either app holds it. */
export type WrittenEntry = Pick<
  DiaryEntry,
  "id" | "ratingHalf" | "review" | "containsSpoilers" | "visibility"
>;

export const DIARY_WORDS = {
  rating: "Rating",
  review: "Review",
  reviewHint: "What did you make of it?",
  spoilers: "This review contains spoilers",
  audience: "Who can see this",
  audienceHelp: "A public entry shows in your followers' feeds.",
};
export const REVIEW_MAX = 20_000;
export const DIARY_AUDIENCES: { value: Visibility; label: string }[] = (
  ["public", "friends", "private"] as const
).map((value) => ({ value, label: AUDIENCE_LABELS[value] }));

/** Stars out of five as the half stars an entry keeps; none given is null. */
export const halvesFrom = (stars: number) => (stars === 0 ? null : Math.round(stars * 2));

/** The form for a new entry, or for the `entry` given. `save` answers whether it was saved. */
export function useDiaryForm(entry?: WrittenEntry) {
  const [first] = useState<DiaryFields>({
    ratingHalf: entry?.ratingHalf ?? null,
    review: entry?.review ?? "",
    containsSpoilers: entry?.containsSpoilers ?? false,
    visibility: entry?.visibility ?? "public",
  });
  const [fields, setFields] = useState(first);
  const create = useCreateDiaryEntry();
  const update = useUpdateDiaryEntry();
  const { error, pending } = entry ? update : create;
  return {
    fields,
    set: (change: Partial<DiaryFields>) => setFields((now) => ({ ...now, ...change })),
    changed: (Object.keys(first) as (keyof DiaryFields)[]).some((k) => fields[k] !== first[k]),
    error,
    pending,
    save: async (bookId: string) => {
      const tidy = (f: DiaryFields) => ({ ...f, review: f.review.trim() || null });
      const body = tidy(fields);
      if (!entry) return Boolean(await create.run({ bookId, ...body }));
      // An edit sends only what the reader changed, so a form opened from an older list cannot put old values back.
      const before = tidy(first);
      const change = Object.fromEntries(
        Object.entries(body).filter(([k, v]) => v !== before[k as keyof DiaryFields]),
      );
      if (Object.keys(change).length === 0) return true;
      return Boolean(await update.run({ id: entry.id, ...change }));
    },
  };
}
