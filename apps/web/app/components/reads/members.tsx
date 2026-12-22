import { useCancelOrder, useLeaveRead, useReadPeople, useRefundOrder } from "@foxing/client";
import { SEAT_ROLE } from "@foxing/client/lead";
import { money, personName, priceWords } from "@foxing/client/read-words";
import type { Order, ReadPeoplePage, ReadPrice } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { FormError, ShowMore } from "../ui";

/** Who is in a read or a book club, as everyone in it sees them: names, and who leads. `first` is the page the server sent. */
export function Members({
  readId,
  title,
  first,
}: {
  readId: string;
  title: string;
  first?: ReadPeoplePage;
}) {
  const list = useReadPeople(readId);
  const people = list.data?.pages.flatMap((p) => p.people) ?? first?.people ?? [];
  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        {title}
      </h2>
      {people.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {list.isError ? "The list did not load. Reload the page." : "Loading..."}
        </p>
      ) : (
        <ul className="cap-stack" data-gap="2">
          {people.map((p) => (
            <li key={p.userId} className="cap-text" data-size="small" data-face="ui">
              {p.profile ? (
                <Link to={`/u/${p.profile.username}`}>{personName(p.profile)}</Link>
              ) : (
                personName(null)
              )}
              {SEAT_ROLE[p.role] ? <span data-tone="dim"> · {SEAT_ROLE[p.role]}</span> : null}
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </section>
  );
}

/**
 * What the member pays for their own seat, and their ways out of it that keep or return money: a payment made each month or year
 * stops at the end of the time paid for, and while the refund rule allows one, the money comes back and the seat ends.
 */
export function Payment({ order, onLeft }: { order: Order; onLeft: () => void }) {
  const cancel = useCancelOrder();
  const refund = useRefundOrder();
  const again = order.price.kind === "monthly" || order.price.kind === "yearly";
  const until = order.periodEnd ? <Time at={order.periodEnd} format="date" /> : null;
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <p className="cap-text" data-size="small" data-face="ui">
        You pay {priceWords(order.price as ReadPrice)}.
        {again && until ? (
          <>
            {order.endsAtPeriodEnd ? " It stops on " : " Paid until "}
            {until}.
          </>
        ) : null}
      </p>
      {again && !order.endsAtPeriodEnd ? (
        <button
          type="button"
          className="cap-btn"
          disabled={cancel.pending}
          onClick={() => void cancel.run(order.id)}
        >
          Stop paying when that time ends
        </button>
      ) : null}
      {order.refundableCents > 0 ? (
        <button
          type="button"
          className="cap-btn"
          disabled={refund.pending}
          onClick={() => void refund.run(order.id).then((done) => done && onLeft())}
        >
          Get {money(order.refundableCents, order.price.currency)} back and leave
        </button>
      ) : null}
      <FormError error={cancel.error ?? refund.error} />
    </div>
  );
}

/**
 * Giving up a seat in a read or a place in a book club; the leader hands over or closes instead. `order` is what the member pays
 * for the seat, if anything: leaving ends it at once and returns nothing, so the gentler ways out are offered first.
 */
export function Leave({
  readId,
  label,
  note,
  order,
  onLeft,
}: {
  readId: string;
  label: string;
  note?: string;
  order?: Order | null;
  onLeft: () => void;
}) {
  const leave = useLeaveRead();
  const paid = order && (order.status === "paid" || order.status === "past_due") ? order : null;
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      {paid ? <Payment order={paid} onLeft={onLeft} /> : null}
      <button
        type="button"
        className="cap-btn"
        disabled={leave.pending}
        onClick={() => void leave.run({ readId }).then((left) => left && onLeft())}
      >
        {label}
      </button>
      {note || paid ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {[note, paid ? "Leaving ends what you paid for now, and nothing is given back." : null]
            .filter(Boolean)
            .join(" ")}
        </p>
      ) : null}
      <FormError error={leave.error} />
    </div>
  );
}
