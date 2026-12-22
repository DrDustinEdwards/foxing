import { useConfirmAdult, useJoinByCode, useJoinRead, useSeatCheckout } from "@foxing/client";
import { priceWords } from "@foxing/client/read-words";
import type { MySeat, ReadPrice } from "@foxing/types";
import { useState } from "react";
import { FormError } from "../ui";

export type JoinProps = {
  /** The read's or the book club's id. */
  id: string;
  what: "read" | "club";
  price: ReadPrice | null;
  adultsOnly?: boolean;
  canJoin: boolean;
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
  memberApproval,
  seat,
  ...p
}: JoinProps) {
  const [confirmed, setConfirmed] = useState(p.adult);
  const confirmAdult = useConfirmAdult();
  const join = useJoinRead();
  const byCode = useJoinByCode();
  const checkout = useSeatCheckout(id);
  const pending = join.pending || byCode.pending || checkout.pending;
  const leader = what === "club" ? "The club's leader" : "The leader";
  const waiting = {
    requested: `You asked to join. ${leader} has not answered yet.`,
    waitlisted:
      what === "club"
        ? `You asked to join. ${leader} has not answered yet.`
        : "You are on the waiting list.",
    banned: `You cannot join this ${what}.`,
  }[seat?.status as string];

  async function pay() {
    const order = await checkout.run({ code: p.code });
    if (order) window.location.assign(order.url);
  }
  async function take() {
    const joined = p.code ? await byCode.run({ code: p.code }) : await join.run({ readId: id });
    if (joined?.seat.status === "pending_payment") await pay();
  }

  if (waiting)
    return (
      <p className="cap-text" role="status">
        {waiting}
      </p>
    );
  if (!canJoin && seat?.status !== "invited" && seat?.status !== "pending_payment")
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
      <button
        type="button"
        className="cap-btn"
        data-variant="primary"
        disabled={pending}
        onClick={() => void (unpaid ? pay() : take())}
      >
        {unpaid
          ? `Pay for your ${what === "club" ? "place" : "seat"} (${priceWords(price)})`
          : seat?.status === "invited"
            ? "Accept the invitation"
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
      <FormError error={join.error ?? byCode.error ?? checkout.error} />
    </div>
  );
}
