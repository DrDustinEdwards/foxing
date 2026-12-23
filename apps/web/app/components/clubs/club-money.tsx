// A club's money on its pages: a meeting's ticket or shared cost, a seat given to someone else, and a donation. Every payment
// leaves for Stripe's checkout and comes back to the page it started from.
import {
  useClaimGift,
  useGifts,
  useGiftCheckout,
  useGive,
  useMe,
  useMeetingCheckout,
  useSetMeetingMoney,
} from "@foxing/client";
import {
  meetingMoneyDraft,
  meetingMoneyFrom,
  meetingMoneyLine,
  typedCents,
} from "@foxing/client/money-forms";
import { REFUND_FEE } from "@foxing/client/read-form";
import { money, priceWords } from "@foxing/client/read-words";
import type { CheckoutResult, ReadMeeting, ReadPrice } from "@foxing/types";
import { useState } from "react";
import { useAsksForm } from "../reads/join-asks";
import { FormError } from "../ui";
import { AdultStep, TO_PAY } from "~/components/adult-step";
import { Help } from "../form-fields";
import { typedIn } from "~/lib/read-form";

export const leave = (order: CheckoutResult | undefined) => {
  if (order) window.location.assign(order.url);
};

/**
 * A meeting's money, as every member sees it: the ticket's price, or the cost, what it was for, what each person pays toward it
 * and how much has come in. The people leading set it. `mayPay` is false for a meeting that is over or called off, and `owner`
 * is the leader the money goes to, who never pays.
 */
export function MeetingMoney({
  meeting,
  leads,
  owner,
  viewerId,
  mayPay,
}: {
  meeting: ReadMeeting;
  leads: boolean;
  owner: boolean;
  viewerId: string;
  mayPay: boolean;
}) {
  const m = meeting.money;
  const underAge = useUnderAge();
  const checkout = useMeetingCheckout(meeting.id);
  const [open, setOpen] = useState(false);
  const mine = m?.paidBy.includes(viewerId);
  const canPay = m && mayPay && !mine && !owner && m.dueCents > 0;
  return (
    <div className="cap-stack" data-gap="2" data-align="start">
      {m ? (
        <p className="cap-text" data-size="small" data-face="ui">
          {meetingMoneyLine(m)}
        </p>
      ) : null}
      {canPay && underAge ? (
        <AdultStep why={TO_PAY} />
      ) : canPay ? (
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          disabled={checkout.pending}
          onClick={() => void checkout.run().then(leave)}
        >
          {m.costCents ? "Pay your share" : "Buy a ticket"} ({money(m.dueCents, "usd")})
        </button>
      ) : null}
      {m && mine ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          You have paid.
        </p>
      ) : null}
      {leads && mayPay ? (
        <button type="button" className="fx-ui-accent" onClick={() => setOpen((v) => !v)}>
          {open ? "Cancel" : m ? "Change the price" : "Add a price or a shared cost"}
        </button>
      ) : null}
      {open ? <MoneyForm meeting={meeting} onSaved={() => setOpen(false)} /> : null}
      <FormError error={checkout.error} />
    </div>
  );
}

/** What the money is and how much. Mounted when it opens, so it starts from what is saved each time. */
function MoneyForm({ meeting, onSaved }: { meeting: ReadMeeting; onSaved: () => void }) {
  const set = useSetMeetingMoney(meeting.id);
  const draft = meetingMoneyDraft(meeting.money);
  const [shared, setShared] = useState(draft.shared);
  const [problem, setProblem] = useState<string | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typed = typedIn(new FormData(e.currentTarget));
    const input = meetingMoneyFrom({
      shared,
      amount: typed("amount"),
      each: typed("each"),
      note: typed("note"),
    });
    setProblem(typeof input === "string" ? input : null);
    if (typeof input !== "string" && (await set.run(input))) onSaved();
  }

  return (
    <form onSubmit={(e) => void save(e)} className="cap-stack" data-gap="2">
      <select
        aria-label="What the money is"
        className="cap-input"
        value={shared ? "cost" : "price"}
        onChange={(e) => setShared(e.target.value === "cost")}
      >
        <option value="price">A ticket each person buys</option>
        <option value="cost">A cost everyone going shares</option>
      </select>
      <input
        name="amount"
        inputMode="decimal"
        aria-label={
          shared ? "The whole cost in US dollars" : "Ticket price in US dollars; empty for none"
        }
        placeholder={shared ? "The whole cost in US dollars" : "Ticket price in US dollars"}
        defaultValue={draft.amount}
        className="cap-input"
      />
      {shared ? (
        <>
          <input
            name="each"
            inputMode="decimal"
            required
            aria-label="What each person pays in US dollars"
            placeholder="What each person pays"
            defaultValue={draft.each}
            className="cap-input"
          />
          <input
            name="note"
            maxLength={120}
            aria-label="What the cost was for"
            placeholder="What the cost was for"
            defaultValue={draft.note}
            className="cap-input"
          />
        </>
      ) : (
        <Help>{REFUND_FEE}</Help>
      )}
      <button type="submit" className="cap-btn" data-size="sm" disabled={set.pending}>
        Save
      </button>
      <FormError error={problem ?? set.error} />
    </form>
  );
}

/** A member of a free club was never asked their age; every payment needs it. */
function useUnderAge() {
  const profile = useMe().data?.profile;
  return !!profile && !profile.adultConfirmedAt;
}

/**
 * What a member can pay for beyond their own place: a seat for someone else, with the link to send them, and a donation to the
 * club. The gift is offered only where a seat has a price and anyone may take one: where the leader approves each member, the
 * leader invites them, and gifts already paid for keep their links.
 */
export function GiveSection({
  readId,
  price,
  origin,
  ...p
}: {
  readId: string;
  price: ReadPrice | null;
  origin: string;
  memberApproval: boolean;
}) {
  const underAge = useUnderAge();
  const sells = !!price && price.kind !== "group";
  const gift = useGiftCheckout(readId);
  const gifts = useGifts(readId, sells);

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        Give
      </h2>
      {underAge ? <AdultStep why={TO_PAY} /> : null}
      {sells ? (
        <div className="cap-stack" data-gap="3" data-align="start">
          {underAge || p.memberApproval ? null : (
            <button
              type="button"
              className="cap-btn"
              disabled={gift.pending}
              onClick={() => void gift.run().then(leave)}
            >
              Give someone a place ({priceWords({ ...price, kind: "once" })})
            </button>
          )}
          {price.kind === "once" || p.memberApproval ? null : (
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
      {underAge ? null : <GiveForm readId={readId} label="Give to the club" />}
    </section>
  );
}

/** An amount the giver chooses, for a club, a read or a writer's page. */
export function GiveForm({ readId, label }: { readId: string; label: string }) {
  const give = useGive(readId);

  async function onGive(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // An amount that cannot be read is sent as nothing, and the server says what it takes.
    const amountCents = typedCents(typedIn(new FormData(e.currentTarget))("amount")) || 0;
    leave(await give.run({ amountCents }));
  }

  return (
    <>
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
          {label}
        </button>
      </form>
      <FormError error={give.error} />
    </>
  );
}

/** The page a gift's link opens: one button takes the seat. */
export function ClaimGift({
  code,
  asked,
  onClaimed,
}: {
  code: string;
  /** The rules and questions the place comes with. */
  asked: { rules: string | null; questions: string[] };
  onClaimed: (readId: string) => void;
}) {
  const claim = useClaimGift();
  const asks = useAsksForm({ data: asked });
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      {asks.fields}
      <button
        type="button"
        className="cap-btn"
        data-variant="primary"
        disabled={claim.pending || !asks.ready}
        onClick={() =>
          void claim.run({ code, ...asks.input }).then((done) => done && onClaimed(done.readId))
        }
      >
        Take your place
      </button>
      <FormError error={claim.error} />
    </div>
  );
}
