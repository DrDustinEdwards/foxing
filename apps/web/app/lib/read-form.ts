// What the read's form sends: read back from its fields, checked, and cut down to what its leader changed.
import type { CreateReadInput, ReadInfo, UpdateReadInput } from "@foxing/types";

export const money = (cents: number, currency: string) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: currency.toUpperCase() });

export const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

/** For a confirm dialog, which stays open only when its action throws: the hook has put the reason on the page behind it. */
export function must(done: unknown): void {
  if (!done) throw new Error("That did not work. Close this to see why.");
}

/** The form's fields as the API takes them. A cleared field is null, which an update reads as "clear it"; a new read leaves those out. */
export function readFieldsFrom(form: FormData): UpdateReadInput & { title: string } {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const selfPaced = form.get("pacing") === "self";
  const weekdays = EVERY_DAY.filter((day) => form.get(`weekday${day}`) === "on");
  const kind = text("priceKind");
  return {
    title: text("title"),
    about: text("about") || null,
    bookId: text("bookId") || undefined,
    startsOn: text("startsOn") || null,
    openTime: text("openTime") || undefined,
    selfPaced,
    pace: selfPaced
      ? undefined
      : {
          chaptersPerOpening: Number(text("chaptersPerOpening")) || 1,
          weekdays,
        },
    visibility: form.get("visibility") === "private" ? ("private" as const) : ("public" as const),
    memberApproval: form.get("memberApproval") === "on",
    adultsOnly: form.get("adultsOnly") === "on",
    seatLimit: Number(text("seatLimit")) || null,
    price:
      kind === "once" || kind === "monthly"
        ? { cents: Math.round(Number(text("priceDollars")) * 100), currency: "usd", kind }
        : null,
  };
}

/** What the form may not send, in words for its leader; null when it may. */
export function fieldsProblem(fields: UpdateReadInput): string | null {
  if (fields.pace?.weekdays.length === 0) return "Tick a day or more for chapters to open on.";
  return null;
}

/** The read's fields as the form would send them unchanged, so a save sends only what its leader changed. */
function fieldsOf(read: ReadInfo): ReturnType<typeof readFieldsFrom> {
  return {
    title: read.title,
    about: read.about,
    bookId: read.book?.id,
    startsOn: read.startsOn,
    openTime: read.openTime,
    selfPaced: read.selfPaced,
    pace: read.selfPaced
      ? undefined
      : (read.pace ?? { chaptersPerOpening: 1, weekdays: EVERY_DAY }),
    visibility: read.visibility,
    memberApproval: read.memberApproval,
    adultsOnly: read.adultsOnly,
    seatLimit: read.seatLimit,
    price: read.price,
  };
}

/** Only the fields the leader changed: an old form left open does not write back what someone else has since changed. */
export function changedFields(form: FormData, read: ReadInfo): UpdateReadInput {
  const was = fieldsOf(read);
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.fromEntries(
    Object.entries(readFieldsFrom(form)).filter(
      ([key, value]) => !same(value, was[key as keyof typeof was]),
    ),
  );
}

/** A new read takes no nulls: an empty field is left out. */
export function newReadFrom(form: FormData, timezone: string): CreateReadInput {
  const fields = Object.fromEntries(
    Object.entries(readFieldsFrom(form)).filter(([, value]) => value !== null),
  );
  return { ...(fields as Omit<CreateReadInput, "timezone">), timezone };
}
