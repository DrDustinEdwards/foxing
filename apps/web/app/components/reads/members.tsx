import { useState } from "react";
import { useCancelOrder, useLeaveRead, useRefundOrder, useUpdateSeat } from "@foxing/client";
import { useMembers } from "@foxing/client/book-clubs";
import { SEAT_ROLE } from "@foxing/client/lead";
import { money, personName, priceWords } from "@foxing/client/read-words";
import { BELL, LEAVE_WORDS, progressWords } from "@foxing/client/talk-words";
import type { GroupBell, Order, ReadPeoplePage, ReadPrice } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { Time } from "capsomer/react/time";
import { useRouteLoaderData } from "react-router";
import type { loader as RootLoader } from "~/root";
import { Swap } from "../swap";
import { FormError, ShowMore, Status } from "../ui";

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
  const { list, people } = useMembers(readId, first);
  const me = useRouteLoaderData<typeof RootLoader>("root")?.navUser?.username;
  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        {title}
      </h2>
      {people.length === 0 ? (
        <Status>
          {list.isError
            ? "The list did not load. Reload the page."
            : list.isPending
              ? "Loading..."
              : "Nobody yet."}
        </Status>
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
                  <Link
                    to={`/messages?to=${p.userId}`}
                    aria-label={`Message ${personName(p.profile)}`}
                  >
                    Message
                  </Link>
                </>
              ) : null}
              {progressWords(p) ? <span data-tone="dim"> · {progressWords(p)}</span> : null}
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </section>
  );
}

/** The bell: what this read or club may tell the reader about. News of their own seat and money always comes. */
export function Bell({ readId, notify }: { readId: string; notify: GroupBell }) {
  const seat = useUpdateSeat();
  const [chosen, setChosen] = useState(notify);

  async function choose(next: GroupBell) {
    setChosen(next);
    if (!(await seat.run({ readId, notify: next }))) setChosen(notify);
  }

  return (
    <div className="cap-field">
      <label htmlFor="bell" className="cap-text" data-size="small" data-face="ui">
        Notify me about
      </label>
      <NativeSelect
        id="bell"
        size="sm"
        value={chosen}
        disabled={seat.pending}
        options={BELL}
        onChange={(e) => void choose(e.target.value as GroupBell)}
      />
      <FormError error={seat.error} />
    </div>
  );
}

const refundWords = (order: Order) =>
  `Get ${money(order.refundableCents, order.price.currency)} back and leave`;

/**
 * What the member pays for their own seat, and their ways out of it that keep or return money: a payment made each month or year
 * stops at the end of the time paid for, and while the refund rule allows one, the money comes back and the seat ends.
 */
function Payment({ order, onRefund }: { order: Order; onRefund: () => void }) {
  const cancel = useCancelOrder();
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
        <button type="button" className="cap-btn" onClick={onRefund}>
          {refundWords(order)}
        </button>
      ) : null}
      <FormError error={cancel.error} />
    </div>
  );
}

/**
 * Giving up a seat in a read or a place in a book club; the leader hands over or closes instead. `order` is what the member pays
 * for the seat, if anything: leaving ends it at once and returns nothing, so the gentler ways out are offered first, and with no
 * `label` they are the only ones.
 */
export function Leave({
  readId,
  label,
  note,
  order,
  onLeft,
}: {
  readId: string;
  label?: string;
  note?: string;
  order?: Order | null;
  onLeft: () => void;
}) {
  const leave = useLeaveRead();
  const refund = useRefundOrder();
  // Asked once more before going, with the choice of what happens to what they wrote.
  const [asking, setAsking] = useState<"leave" | "refund" | null>(null);
  const [takeDown, setTakeDown] = useState(false);
  const paid = order && (order.status === "paid" || order.status === "past_due") ? order : null;
  const paidNote =
    paid && asking === "leave"
      ? "Leaving ends what you paid for now, and nothing is given back."
      : null;
  const words = [note, paidNote].filter(Boolean).join(" ");
  const pending = leave.pending || refund.pending;

  async function go() {
    // The refund ends the seat. Leaving after it is only for taking down what they wrote, and is what a second try does.
    if (asking === "refund" && paid) {
      if (!(await refund.run(paid.id))) return;
      if (!takeDown) return onLeft();
      setAsking("leave");
    }
    if (await leave.run({ readId, keepWriting: !takeDown })) onLeft();
  }

  // The question takes the buttons' place and gives it back: `Swap` moves the focus with them.
  if (!asking)
    return (
      <Swap step={asking}>
        <div className="cap-stack" data-gap="3" data-align="start">
          {paid ? <Payment order={paid} onRefund={() => setAsking("refund")} /> : null}
          {label ? (
            <button type="button" className="cap-btn" onClick={() => setAsking("leave")}>
              {label}
            </button>
          ) : null}
        </div>
      </Swap>
    );
  return (
    <Swap step={asking}>
      <div className="cap-stack" data-gap="3" data-align="start">
        <label className="cap-cluster" data-gap="3">
          <input
            type="checkbox"
            checked={takeDown}
            onChange={(e) => setTakeDown(e.target.checked)}
          />
          <span className="cap-text" data-size="small" data-face="ui">
            {LEAVE_WORDS.ask}
          </span>
        </label>
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {takeDown ? LEAVE_WORDS.takeDown : LEAVE_WORDS.keep}
        </p>
        <div className="cap-cluster" data-gap="3">
          <button type="button" className="cap-btn" disabled={pending} onClick={() => void go()}>
            {pending
              ? "Leaving..."
              : asking === "refund" && paid
                ? refundWords(paid)
                : (label ?? "Leave")}
          </button>
          <button
            type="button"
            className="cap-btn"
            data-variant="quiet"
            onClick={() => setAsking(null)}
          >
            Stay
          </button>
        </div>
        {words ? (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {words}
          </p>
        ) : null}
        <FormError error={refund.error ?? leave.error} />
      </div>
    </Swap>
  );
}
