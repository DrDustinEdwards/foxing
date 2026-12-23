// The web's part of the read's form: its fields gathered from the submitted form. What they may hold and what is sent is
// @foxing/client's read-form, shared with the phone.
import { EVERY_DAY, type ReadFields } from "@foxing/client/read-form";

/** For a confirm dialog, which stays open only when its action throws: the hook has put the reason on the page behind it. */
export function must(done: unknown): void {
  if (!done) throw new Error("That did not work. Close this to see why.");
}

/** The moment a datetime-local field holds; null when it is empty. */
export const fromDateField = (text: string) => (text ? new Date(text).getTime() : null);

/** The form's fields as they were typed. */
export function formFields(form: FormData): ReadFields {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const kind = text("priceKind");
  return {
    title: text("title"),
    about: text("about"),
    book: text("bookId") ? { id: text("bookId") } : null,
    startsOn: text("startsOn"),
    openTime: text("openTime"),
    selfPaced: form.get("pacing") === "self",
    weekdays: EVERY_DAY.filter((day) => form.get(`weekday${day}`) === "on"),
    chaptersPerOpening: text("chaptersPerOpening"),
    visibility: form.get("visibility") === "private" ? "private" : "public",
    memberApproval: form.get("memberApproval") === "on",
    adultsOnly: form.get("adultsOnly") === "on",
    seatLimit: text("seatLimit"),
    priceKind: kind === "once" || kind === "monthly" || kind === "yearly" ? kind : "free",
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
