// The web's part of the read's form: its fields gathered from the submitted form. What they may hold and what is sent is
// @foxing/client's read-form, shared with the phone.
import { EVERY_DAY, NEW_READ, type ReadFields } from "@foxing/client/read-form";

/** For a confirm dialog, which stays open only when its action throws: the hook has put the reason on the page behind it. */
export function must(done: unknown): void {
  if (!done) throw new Error("That did not work. Close this to see why.");
}

/** The moment a datetime-local field holds; null when it is empty. */
export const fromDateField = (text: string) => (text ? new Date(text).getTime() : null);

/** A form's boxes as they were typed, by name. */
export const typedIn = (form: FormData) => (name: string) => String(form.get(name) ?? "");

/**
 * The form's fields as they were typed. An unticked box is not in the FormData, so for a form that leaves some fields out, `has`
 * says which it has, and the rest stay as they `was`.
 */
export function formFields(
  form: FormData,
  was: ReadFields = NEW_READ,
  has: (name: string) => boolean = () => true,
): ReadFields {
  const typed = typedIn(form);
  const text = <K extends keyof ReadFields>(name: K) =>
    has(name) ? typed(name).trim() : (was[name] as string);
  const ticked = (name: "memberApproval" | "adultsOnly") =>
    has(name) ? form.get(name) === "on" : was[name];
  const kind = text("priceKind");
  return {
    title: text("title"),
    about: text("about"),
    book: has("bookId") ? (typed("bookId") ? { id: typed("bookId") } : null) : was.book,
    startsOn: text("startsOn"),
    openTime: text("openTime"),
    selfPaced: has("pacing") ? typed("pacing") === "self" : was.selfPaced,
    weekdays: has("weekday1")
      ? EVERY_DAY.filter((day) => form.get(`weekday${day}`) === "on")
      : was.weekdays,
    chaptersPerOpening: text("chaptersPerOpening"),
    visibility: text("visibility") === "private" ? "private" : "public",
    memberApproval: ticked("memberApproval"),
    adultsOnly: ticked("adultsOnly"),
    seatLimit: text("seatLimit"),
    priceKind: kind === "once" || kind === "monthly" ? kind : "free",
    priceDollars: text("priceDollars"),
    joinQuestions: text("joinQuestions"),
    rules: text("rules"),
    welcome: text("welcome"),
  };
}

/** A moment as a datetime-local field holds it, on the browser's clock; nothing for no moment. */
export function toField(at: number | null): string {
  if (at === null) return "";
  return new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
