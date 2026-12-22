// A club's money on its pages: a meeting's ticket or shared cost, a seat given to someone else, and a donation. Every payment
// leaves for Stripe's checkout and comes back to the page it started from.
import {
  useClaimGift,
  useGifts,
  useGiftCheckout,
  useGive,
  useMeetingCheckout,
  useSetMeetingMoney,
} from "@foxing/client";
import { money, priceWords } from "@foxing/client/read-words";
import type { CheckoutResult, ReadMeeting, ReadPrice } from "@foxing/types";
import { useState } from "react";
import { FormError } from "../ui";

const leave = (order: CheckoutResult | undefined) => {
  if (order) window.location.assign(order.url);
};
const cents = (form: FormData, name: string) => {
  const n = Math.round(Number(form.get(name)) * 100);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * A meeting's money, as every member sees it: the ticket's price, or the cost, what it was for, each person's share and how much
 * has come in. The people leading set it; `mayPay` is false for a meeting that is over or called off.
 */
export function MeetingMoney({
  meeting,
  leads,
  viewerId,
  mayPay,
}: {
  meeting: ReadMeeting;
  leads: boolean;
  viewerId: string;
  mayPay: boolean;
}) {
  const m = meeting.money;
  const set = useSetMeetingMoney(meeting.id);
  const checkout = useMeetingCheckout(meeting.id);
  const [open, setOpen] = useState(false);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const shared = form.get("kind") === "cost";
    const amount = cents(form, "amount");
    const saved = await set.run({
      priceCents: shared ? null : amount,
      costCents: shared ? amount : null,
      costNote: shared ? String(form.get("note") ?? "").trim() || null : null,
    });
    if (saved) setOpen(false);
  }

  const mine = m?.paidBy.includes(viewerId);
  return (
    <div className="cap-stack" data-gap="2" data-align="start">
      {m ? (
        <p className="cap-text" data-size="small" data-face="ui">
          {m.priceCents
            ? `Ticket ${money(m.priceCents, "usd")}`
            : `${m.costNote ?? "Shared cost"} ${money(m.costCents ?? 0, "usd")}, ${money(m.dueCents, "usd")} each`}
          {` · ${money(m.paidCents, "usd")} paid by ${m.paidBy.length}`}
        </p>
      ) : null}
      {m && mayPay && !mine ? (
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          disabled={checkout.pending}
          onClick={() => void checkout.run().then(leave)}
        >
          {m.priceCents ? "Buy a ticket" : "Pay your share"} ({money(m.dueCents, "usd")})
        </button>
      ) : null}
      {m && mine ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          You have paid.
        </p>
      ) : null}
      {leads && mayPay ? (
        <button type="button" className="fx-club-schedule-btn" onClick={() => setOpen((v) => !v)}>
          {open ? "Cancel" : m ? "Change the price" : "Add a price or a shared cost"}
        </button>
      ) : null}
      {open ? (
        <form onSubmit={(e) => void save(e)} className="cap-stack" data-gap="2">
          <select
            name="kind"
            aria-label="What the money is"
            className="cap-input"
            defaultValue={m?.costCents ? "cost" : "price"}
          >
            <option value="price">A ticket each person buys</option>
            <option value="cost">A cost everyone going shares</option>
          </select>
          <input
            name="amount"
            inputMode="decimal"
            aria-label="Amount in US dollars; empty for none"
            placeholder="Amount in US dollars"
            defaultValue={m ? String((m.priceCents ?? m.costCents ?? 0) / 100) : ""}
            className="cap-input"
          />
          <input
            name="note"
            maxLength={120}
            aria-label="What a shared cost was for"
            placeholder="What a shared cost was for"
            defaultValue={m?.costNote ?? ""}
            className="cap-input"
          />
          <button type="submit" className="cap-btn" data-size="sm" disabled={set.pending}>
            Save
          </button>
        </form>
      ) : null}
      <FormError error={checkout.error ?? set.error} />
    </div>
  );
}

/**
 * What a member can pay for beyond their own place: a seat for someone else, with the link to send them, and a donation to the
 * club. The gift is offered only where a seat has a price.
 */
export function GiveSection({
  readId,
  price,
  origin,
}: {
  readId: string;
  price: ReadPrice | null;
  origin: string;
}) {
  const sells = !!price && price.kind !== "group";
  const gift = useGiftCheckout(readId);
  const gifts = useGifts(readId, sells);
  const give = useGive(readId);

  async function onGive(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const amountCents = cents(new FormData(e.currentTarget), "amount");
    if (amountCents) leave(await give.run({ amountCents }));
  }

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        Give
      </h2>
      {sells ? (
        <div className="cap-stack" data-gap="3" data-align="start">
          <button
            type="button"
            className="cap-btn"
            disabled={gift.pending}
            onClick={() => void gift.run().then(leave)}
          >
            Give someone a place ({priceWords({ ...price, kind: "once" })})
          </button>
          {price.kind === "once" ? null : (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              Pays for one {price.kind === "yearly" ? "year" : "month"}. It does not renew.
            </p>
          )}
          {(gifts.data ?? []).map((g) => (
            <p key={g.order.id} className="cap-text" data-size="small" data-face="ui">
              {g.code ? `Send this link: ${origin}/gifts/${g.code}` : "Your gift was claimed."}
            </p>
          ))}
          <FormError error={gift.error} />
        </div>
      ) : null}
      <form onSubmit={(e) => void onGive(e)} className="cap-cluster" data-gap="2">
        <input
          name="amount"
          inputMode="decimal"
          required
          aria-label="Amount to give in US dollars"
          placeholder="Amount in US dollars"
          className="cap-input"
        />
        <button type="submit" className="cap-btn" disabled={give.pending}>
          Give to the club
        </button>
      </form>
      <FormError error={give.error} />
    </section>
  );
}

/** The page a gift's link opens: one button takes the seat. */
export function ClaimGift({
  code,
  onClaimed,
}: {
  code: string;
  onClaimed: (readId: string) => void;
}) {
  const claim = useClaimGift();
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <button
        type="button"
        className="cap-btn"
        data-variant="primary"
        disabled={claim.pending}
        onClick={() => void claim.run({ code }).then((done) => done && onClaimed(done.readId))}
      >
        Take your place
      </button>
      <FormError error={claim.error} />
    </div>
  );
}
