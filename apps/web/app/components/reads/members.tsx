import { useState } from "react";
import {
  useCancelOrder,
  useLeaveRead,
  useReadPeople,
  useRefundOrder,
  useUpdateSeat,
} from "@foxing/client";
import { SEAT_ROLE } from "@foxing/client/lead";
import { money, personName, priceWords } from "@foxing/client/read-words";
import type { GroupBell, Order, ReadPeoplePage, ReadPrice } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { Time } from "capsomer/react/time";
import { useRouteLoaderData } from "react-router";
import type { loader as RootLoader } from "~/root";
import { FormError, ShowMore } from "../ui";

/** Who is in a read or a book club, as everyone in it sees them: names, who leads, and the place of those who share theirs. `first` is the page the server sent. */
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
  const me = useRouteLoaderData<typeof RootLoader>("root")?.navUser?.username;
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
              {p.profile && p.profile.username !== me ? (
                <>
                  {" · "}
                  <Link to={`/messages?to=${p.userId}`}>Message</Link>
                </>
              ) : null}
              {p.progress && p.progress.of > 0 ? (
                <span data-tone="dim">
                  {" "}
                  · {p.progress.finished} of {p.progress.of}
                  {p.progress.stopped ? ", stopped reading" : ""}
                  {p.progress.again ? ", reading again" : ""}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </section>
  );
}

const BELL: { value: GroupBell; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "replies", label: "Only replies to me" },
  { value: "off", label: "Nothing" },
];

/** The bell: what this read or club may tell the reader about. News of their own seat and money always comes. */
export function Bell({ readId, notify }: { readId: string; notify: GroupBell }) {
  const seat = useUpdateSeat();
  return (
    <div className="cap-field">
      <label htmlFor="bell" className="cap-text" data-size="small" data-face="ui">
        Notify me about
      </label>
      <NativeSelect
        id="bell"
        size="sm"
        defaultValue={notify}
        disabled={seat.pending}
        options={BELL}
        onChange={(e) => void seat.run({ readId, notify: e.target.value as GroupBell })}
      />
      <FormError error={seat.error} />
    </div>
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
  // Asked once more before going, with the choice of what happens to what they wrote.
  const [asking, setAsking] = useState(false);
  const [takeDown, setTakeDown] = useState(false);
  const paid = order && (order.status === "paid" || order.status === "past_due") ? order : null;
  const paidNote = paid ? "Leaving ends what you paid for now, and nothing is given back." : null;
  const words = [note, paidNote].filter(Boolean).join(" ");
  if (!asking)
    return (
      <div className="cap-stack" data-gap="3" data-align="start">
        {paid ? <Payment order={paid} onLeft={onLeft} /> : null}
        <button type="button" className="cap-btn" onClick={() => setAsking(true)}>
          {label}
        </button>
      </div>
    );
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <label className="cap-cluster" data-gap="3">
        <input type="checkbox" checked={takeDown} onChange={(e) => setTakeDown(e.target.checked)} />
        <span className="cap-text" data-size="small" data-face="ui">
          Take down what I wrote here as I go
        </span>
      </label>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {takeDown
          ? "Your posts will show as taken down, and the notes you shared here become yours alone."
          : "Your posts and shared notes stay for the others."}
      </p>
      <div className="cap-cluster" data-gap="3">
        <button
          type="button"
          className="cap-btn"
          disabled={leave.pending}
          onClick={() =>
            void leave.run({ readId, keepWriting: !takeDown }).then((left) => left && onLeft())
          }
        >
          {leave.pending ? "Leaving..." : label}
        </button>
        <button
          type="button"
          className="cap-btn"
          data-variant="quiet"
          onClick={() => setAsking(false)}
        >
          Stay
        </button>
      </div>
      {words ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {words}
        </p>
      ) : null}
      <FormError error={leave.error} />
    </div>
  );
}
