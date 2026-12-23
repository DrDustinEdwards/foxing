import { useConfirmAdult, useJoinByCode, useJoinRead, useSeatCheckout } from "@foxing/client";
import { priceWords } from "@foxing/client/read-words";
import type { MySeat, ReadPrice } from "@foxing/types";
import { useState } from "react";
import { FormError } from "../ui";
import { useJoinAsksForm } from "./join-asks";

export type JoinProps = {
  /** The read's or the book club's id. */
  id: string;
  what: "read" | "club";
  price: ReadPrice | null;
  adultsOnly?: boolean;
  canJoin: boolean;
  /** Every place is taken: joining puts the person on the waiting list. */
  full?: boolean;
  memberApproval: boolean;
  /** The viewer's requested, invited or ended place. */
  seat: Pick<MySeat, "status"> | null;
  code?: string;
  /** The viewer has said they are 18 or over. */
  adult: boolean;
};

/**
 * Joining a read or a book club: straight in when it is free, by way of the leader when it asks first, and on to payment when a
 * seat has a price. One for adults, like a paid seat, first asks the person to say they are 18 or over.
 */
export function Join({
  id,
  what,
  price,
  adultsOnly,
  canJoin,
  full,
  memberApproval,
  seat,
  ...p
}: JoinProps) {
  const [confirmed, setConfirmed] = useState(p.adult);
  const confirmAdult = useConfirmAdult();
  const join = useJoinRead();
  const byCode = useJoinByCode();
  const checkout = useSeatCheckout(id);
  const asks = useJoinAsksForm(id, p.code);
  const pending = join.pending || byCode.pending || checkout.pending;
  const leader = what === "club" ? "The club's leader" : "The leader";
  const waiting = {
    requested: `You asked to join. ${leader} has not answered yet.`,
    waitlisted: "You are on the waiting list. You are told when a place is yours.",
    banned: `You cannot join this ${what}.`,
  }[seat?.status as string];

  async function pay() {
    const order = await checkout.run({ code: p.code });
    if (order) window.location.assign(order.url);
  }
  async function take() {
    const joined = p.code
      ? await byCode.run({ code: p.code, ...asks.input })
      : await join.run({ readId: id, ...asks.input });
    if (joined?.seat.status === "pending_payment") await pay();
  }

  if (waiting)
    return (
      <p className="cap-text" role="status">
        {waiting}
      </p>
    );
  if (!canJoin && !full && seat?.status !== "invited" && seat?.status !== "pending_payment")
    return (
      <p className="cap-text">
        This {what} is not taking new {what === "club" ? "members" : "readers"}.
      </p>
    );
  const unpaid = seat?.status === "pending_payment";
  const paid = price && price.kind !== "group" ? price : null;
  if ((adultsOnly || paid) && !confirmed)
    return (
      <div className="cap-stack" data-gap="3" data-align="start">
        <p className="cap-text">
          {adultsOnly ? `This ${what} is for adults.` : "Paying needs you to be 18 or over."}
        </p>
        <button
          type="button"
          className="cap-btn"
          disabled={confirmAdult.pending}
          onClick={() => void confirmAdult.run().then((done) => done && setConfirmed(true))}
        >
          I am 18 or over
        </button>
        <FormError error={confirmAdult.error} />
      </div>
    );
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      {unpaid ? null : asks.fields}
      <button
        type="button"
        className="cap-btn"
        data-variant="primary"
        disabled={pending || (!unpaid && !asks.ready)}
        onClick={() => void (unpaid ? pay() : take())}
      >
        {unpaid
          ? `Pay for your ${what === "club" ? "place" : "seat"} (${priceWords(price)})`
          : seat?.status === "invited"
            ? "Accept the invitation"
            : full
              ? "Join the waiting list"
              : memberApproval
                ? "Ask to join"
                : paid
                  ? `Join (${priceWords(paid)})`
                  : `Join this ${what}`}
      </button>
      {what === "club" ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {paid ? "" : "Joining is free. "}You get a seat in what the club is reading.
        </p>
      ) : null}
      <FormError error={asks.error ?? join.error ?? byCode.error ?? checkout.error} />
    </div>
  );
}
