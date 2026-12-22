// Taking a seat: in a read, or as a member of a writer's page, which is the same seat under other words.
import { useConfirmAdult, useJoinByCode, useJoinRead, useSeatCheckout } from "@foxing/client";
import { priceWords } from "@foxing/client/read-words";
import type { MySeat, ReadPrice } from "@foxing/types";
import { useState } from "react";
import { FormError } from "../ui";

const READ = {
  adults: "This read is for adults.",
  paying: "Paying for a seat needs you to be 18 or over.",
  closed: "This read is not taking new readers.",
  join: (price: ReadPrice | null) => (price ? `Join (${priceWords(price)})` : "Join this read"),
  pay: (price: ReadPrice | null) => `Pay for your seat (${priceWords(price)})`,
};

export const MEMBERSHIP: typeof READ = {
  adults: "This writer's page is for adults.",
  paying: "Paying for a membership needs you to be 18 or over.",
  closed: "This writer is not taking new members.",
  join: () => "Become a member",
  pay: () => "Pay for your membership",
};

const WAITING: Partial<Record<MySeat["status"], string>> = {
  requested: "You asked to join. The leader has not answered yet.",
  waitlisted: "You are on the waiting list.",
  banned: "You cannot join.",
};

/** Asks a reader to say they are 18 or over, with the reason why. */
export function ConfirmAdult({ why, onConfirmed }: { why: string; onConfirmed: () => void }) {
  const { run, pending, error } = useConfirmAdult();
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <p className="cap-text">{why}</p>
      <button
        type="button"
        className="cap-btn"
        disabled={pending}
        onClick={() => void run().then((done) => done && onConfirmed())}
      >
        I am 18 or over
      </button>
      <FormError error={error} />
    </div>
  );
}

/**
 * Joining: straight in when it is free, by way of the leader when they ask first, and on to payment when a seat has a price. What is
 * for adults, like a paid seat, first asks the reader to say they are 18 or over.
 */
export function Join({
  read,
  seat,
  asks = false,
  code,
  adult,
  words = READ,
}: {
  read: { id: string; price: ReadPrice | null; adultsOnly: boolean; canJoin: boolean };
  seat: MySeat | null;
  /** The leader lets each reader in. */
  asks?: boolean;
  code?: string;
  adult: boolean;
  words?: typeof READ;
}) {
  const [said, setSaid] = useState(false);
  const confirmed = adult || said;
  const join = useJoinRead();
  const byCode = useJoinByCode();
  const checkout = useSeatCheckout(read.id);
  const pending = join.pending || byCode.pending || checkout.pending;

  async function pay() {
    const order = await checkout.run({ code });
    if (order) window.location.assign(order.url);
  }
  async function take() {
    const joined = code ? await byCode.run({ code }) : await join.run({ readId: read.id });
    if (joined?.seat.status === "pending_payment") await pay();
  }

  const waiting = seat ? WAITING[seat.status] : undefined;
  if (waiting) return <p className="cap-text">{waiting}</p>;
  const unpaid = seat?.status === "pending_payment";
  if (!read.canJoin && seat?.status !== "invited" && !unpaid)
    return <p className="cap-text">{words.closed}</p>;
  if ((read.adultsOnly || (read.price && read.price.kind !== "group")) && !confirmed)
    return (
      <ConfirmAdult
        why={read.adultsOnly ? words.adults : words.paying}
        onConfirmed={() => setSaid(true)}
      />
    );
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <button
        type="button"
        className="cap-btn"
        data-variant="primary"
        disabled={pending}
        onClick={() => void (unpaid ? pay() : take())}
      >
        {unpaid
          ? words.pay(read.price)
          : seat?.status === "invited"
            ? "Accept the invitation"
            : asks
              ? "Ask to join"
              : words.join(read.price)}
      </button>
      <FormError error={join.error ?? byCode.error ?? checkout.error} />
    </div>
  );
}
