// A meeting's money as both apps say it and take it: a ticket each person buys, or a cost the people coming share.
import type { MeetingMoney, MeetingMoneyInput, ReadMeeting } from "@foxing/types";
import { cents, dollars } from "./read-form";
import { money } from "./read-words";

/** A dollar amount someone typed, in cents: null when the field is empty, NaN when it is not an amount. "$1,000" is read as 1000. */
export function typedCents(typed: string): number | null {
  const digits = typed.replace(/[$,\s]/g, "");
  if (!digits) return null;
  return cents(digits) || NaN;
}

/**
 * Whether this person has a ticket or a share still to pay: not the leader, whom it is paid to, nor whoever has paid, nor for a
 * ticket someone going since before it had a price, who keeps their place.
 */
export const owesForMeeting = ({ money: m, myRsvp }: ReadMeeting, owner: boolean) =>
  !!m && !owner && !m.myOrderId && m.dueCents > 0 && (!!m.costCents || myRsvp !== "going");

const usd = (n: number | null) => money(n ?? 0, "usd");

/** "Room hire $120.00 · $10.00 each · $40.00 paid by 4". `ticket` is the ticket's price where it is shown: a phone app has its store's. */
export const meetingMoneyLine = (m: MeetingMoney, ticket = usd(m.priceCents)) =>
  `${
    m.costCents
      ? `${m.costNote ?? "Shared cost"} ${usd(m.costCents)} · ${usd(m.priceCents)} each`
      : `Ticket ${ticket}`
  } · ${usd(m.paidCents)} paid by ${m.paidBy.length}`;

/** What the form holds: `each` and `note` are a shared cost's. */
interface MeetingMoneyDraft {
  shared: boolean;
  amount: string;
  each: string;
  note: string;
}

export const meetingMoneyDraft = (m: MeetingMoney | null): MeetingMoneyDraft => ({
  shared: !!m?.costCents,
  amount: m ? dollars(m.costCents ?? m.priceCents ?? 0) : "",
  each: m?.costCents ? dollars(m.priceCents ?? 0) : "",
  note: m?.costNote ?? "",
});

/** What is saved, or why it cannot be. An amount that cannot be read is never sent as "none": a shared cost would be saved as a ticket. */
export function meetingMoneyFrom(d: MeetingMoneyDraft): MeetingMoneyInput | string {
  const [amount, each] = [typedCents(d.amount), d.shared ? typedCents(d.each) : null];
  if (Number.isNaN(amount) || Number.isNaN(each) || (d.shared && (!amount || !each)))
    return "Enter each amount in dollars, like 8 or 8.50.";
  return d.shared
    ? { priceCents: each, costCents: amount, costNote: d.note.trim() || null }
    : { priceCents: amount, costCents: null, costNote: null };
}
