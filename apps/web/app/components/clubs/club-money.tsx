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
  owesForMeeting,
  typedCents,
} from "@foxing/client/money-forms";
import { REFUND_FEE } from "@foxing/client/read-form";
import { money, priceWords } from "@foxing/client/read-words";
import type { ReadMeeting, ReadPrice } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";
import { useState } from "react";
import { useAsksForm } from "../reads/join-asks";
import { FormError, Status } from "../ui";
import { AdultStep, TO_PAY } from "~/components/adult-step";
import { CopyButton } from "~/components/copy-button";
import { useCheckoutLeave } from "~/components/update-card";
import { Field, Help, INPUT } from "../form-fields";
import { typedIn } from "~/lib/read-form";

/**
 * A meeting's money, as every member sees it: the ticket's price, or the cost, what it was for, what each person pays toward it
 * and how much has come in. Whoever may call the meeting off sets it. `mayPay` is false for a meeting that is over or called off,
 * and `owner` is the leader the money goes to, who never pays.
 */
export function MeetingMoney({
  meeting,
  owner,
  viewerId,
  mayPay,
}: {
  meeting: ReadMeeting;
  owner: boolean;
  viewerId: string;
  mayPay: boolean;
}) {
  const m = meeting.money;
  const underAge = useUnderAge();
  const checkout = useCheckoutLeave(useMeetingCheckout(meeting.id));
  const [open, setOpen] = useState(false);
  const mine = m?.paidBy.includes(viewerId);
  const canPay = m && mayPay && owesForMeeting(meeting, owner);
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
          onClick={() => void checkout.run()}
        >
          {m.costCents ? "Pay your share" : "Buy a ticket"} ({money(m.dueCents, "usd")})
        </button>
      ) : null}
      {m && mine ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          You have paid.
        </p>
      ) : null}
      {meeting.canCallOff && mayPay ? (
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
  const id = `money-${meeting.id}`;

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
      <NativeSelect
        aria-label="What the money is"
        value={shared ? "cost" : "price"}
        onChange={(e) => setShared(e.target.value === "cost")}
        options={[
          { value: "price", label: "A ticket each person buys" },
          { value: "cost", label: "A cost everyone going shares" },
        ]}
      />
      <Field
        id={`${id}-amount`}
        label={shared ? "The whole cost, in US dollars" : "Ticket price, in US dollars"}
        help={shared ? undefined : "Leave it empty for no ticket."}
      >
        <input
          id={`${id}-amount`}
          name="amount"
          inputMode="decimal"
          defaultValue={draft.amount}
          aria-describedby={shared ? undefined : `${id}-amount-help`}
          className={INPUT}
        />
      </Field>
      {shared ? (
        <>
          <Field id={`${id}-each`} label="What each person pays, in US dollars">
            <input
              id={`${id}-each`}
              name="each"
              inputMode="decimal"
              required
              defaultValue={draft.each}
              className={INPUT}
            />
          </Field>
          <Field id={`${id}-note`} label="What the cost was for">
            <input
              id={`${id}-note`}
              name="note"
              maxLength={120}
              defaultValue={draft.note}
              className={INPUT}
            />
          </Field>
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
  takesMoney,
  ...p
}: {
  readId: string;
  /** Whether anything can be paid here now. Gifts already paid for keep their links either way. */
  takesMoney: boolean;
  price: ReadPrice | null;
  origin: string;
  memberApproval: boolean;
}) {
  const underAge = useUnderAge();
  const sells = takesMoney && !!price;
  const gift = useCheckoutLeave(useGiftCheckout(readId));
  const gifts = useGifts(readId);
  // Where nothing can be paid, only links already paid for bring the section up: a failed load there says nothing to anyone.
  if (!takesMoney && !gifts.data?.length) return null;

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        Give
      </h2>
      {underAge && takesMoney ? <AdultStep why={TO_PAY} /> : null}
      {sells && price ? (
        <div className="cap-stack" data-gap="3" data-align="start">
          {underAge || p.memberApproval ? null : (
            <button
              type="button"
              className="cap-btn"
              disabled={gift.pending}
              onClick={() => void gift.run()}
            >
              Give someone a place ({priceWords({ ...price, kind: "once" })})
            </button>
          )}
          {price.kind === "once" || p.memberApproval ? null : (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              Pays for one {price.kind === "yearly" ? "year" : "month"}. It does not renew.
            </p>
          )}
          <FormError error={gift.error} />
        </div>
      ) : null}
      {(gifts.data ?? []).map((g) =>
        g.code ? (
          <GiftLink key={g.order.id} link={`${origin}/gifts/${g.code}`} />
        ) : (
          <p key={g.order.id} className="cap-text" data-size="small" data-face="ui">
            Your gift was claimed.
          </p>
        ),
      )}
      <FormError error={gifts.isError ? "Your gifts did not load. Reload the page." : null} />
      {underAge || !takesMoney ? null : <GiveForm readId={readId} label="Give to the club" />}
    </section>
  );
}

/** A paid gift's link, for the giver to send on. */
function GiftLink({ link }: { link: string }) {
  const [said, setSaid] = useState<string | null>(null);
  return (
    <div className="cap-cluster" data-gap="3" data-align="center">
      <p className="cap-text" data-size="small" data-face="ui">
        Send this link: {link}
      </p>
      <CopyButton text={link} onSaid={setSaid} />
      <Status>{said}</Status>
    </div>
  );
}

/** An amount the giver chooses, for a club, a read, or a writer's page. */
export function GiveForm({ readId, label }: { readId: string; label: string }) {
  const give = useCheckoutLeave(useGive(readId));

  function onGive(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // An amount that cannot be read is sent as nothing, and the server says what it takes.
    const amountCents = typedCents(typedIn(new FormData(e.currentTarget))("amount")) || 0;
    void give.run({ amountCents });
  }

  return (
    <>
      <form onSubmit={(e) => onGive(e)} className="cap-stack" data-gap="2" data-align="start">
        <Field id={`give-${readId}`} label="Amount to give, in US dollars">
          <input
            id={`give-${readId}`}
            name="amount"
            inputMode="decimal"
            required
            className={INPUT}
          />
        </Field>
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
      <Status>{asks.need}</Status>
      <FormError error={claim.error} />
    </div>
  );
}
