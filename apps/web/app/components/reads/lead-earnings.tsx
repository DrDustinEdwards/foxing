// What a read with a price has earned, and each seat paid for. The leader's alone.
import { useReadEarnings, useRefundOrder } from "@foxing/client";
import type { ReadEarnings } from "@foxing/types";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { money, must } from "~/lib/read-form";
import { FormError } from "../ui";

type Sale = ReadEarnings["orders"][number];
const STATUS: Record<Sale["status"], string> = {
  pending: "not paid yet",
  paid: "paid",
  past_due: "payment failed",
  cancelled: "canceled", // codespell:ignore
  refunded: "refunded",
  disputed: "disputed",
  expired: "expired",
};
const nameOf = (o: Sale) => o.buyer?.displayName ?? o.buyer?.username ?? "A reader";

export function LeadEarnings({ readId }: { readId: string }) {
  const list = useReadEarnings(readId);
  const refund = useRefundOrder();
  const refunding = useConfirmAction<Sale>();
  if (list.isPending) {
    return (
      <p className="cap-text" data-tone="dim" role="status">
        Loading...
      </p>
    );
  }
  if (list.isLoadingError) return <FormError error="The earnings did not load. Reload the page." />;
  const [total] = list.data.pages;
  const orders = list.data.pages.flatMap((p) => p.orders);
  /** A row of the sum that ends in Yours. Each row after the first is taken off, and one that is nothing is left out. */
  const sum = (label: string, cents: number, taken = true) =>
    taken && !cents ? null : (
      <div className="cap-spread" data-gap="4">
        <dt className="cap-text">{label}</dt>
        <dd className="cap-text">
          {taken ? "−" : ""}
          {money(cents, total.currency)}
        </dd>
      </div>
    );
  const asked = refunding.subject;

  return (
    <div className="cap-stack" data-gap="6">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <dl className="cap-stack" data-gap="2">
        <div className="cap-spread" data-gap="4">
          <dt className="cap-text">Seats paid for</dt>
          <dd className="cap-text">{total.paidSeats}</dd>
        </div>
        {sum("Readers paid", total.grossCents, false)}
        {sum("Card fees", total.cardFeeCents)}
        {sum("Foxing's fee", total.foxingFeeCents)}
        {sum("Not settled yet", total.unsettledCents)}
        {sum("Your share of refunds", total.takenBackCents)}
        <div className="cap-spread" data-gap="4">
          <dt className="cap-text" data-weight="strong">
            Yours
          </dt>
          <dd className="cap-text" data-weight="strong">
            {money(total.netCents, total.currency)}
          </dd>
        </div>
      </dl>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {total.refundedCents
          ? `Readers were given back ${money(total.refundedCents, total.currency)}. `
          : ""}
        A payment settles a few minutes after it is made.{" "}
        <Link to="/payouts">When and how you are paid</Link>
      </p>

      {orders.length > 0 ? (
        <ul className="cap-stack" data-gap="3">
          {orders.map((o) => (
            <li key={o.id} className="cap-spread fx-lead-chapter" data-gap="4" data-align="center">
              <div className="cap-stack" data-gap="1">
                <span className="cap-text">{nameOf(o)}</span>
                <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                  {money(o.price.cents * o.seatCount, o.price.currency)}
                  {o.seatCount > 1 ? ` for ${o.seatCount} seats` : ""} · {STATUS[o.status]}
                  {o.refundedCents ? ` · ${money(o.refundedCents, total.currency)} refunded` : ""}
                  {" · "}
                  <Time at={o.createdAt} format="exact" />
                </span>
              </div>
              {o.refundableCents > 0 ? (
                <button
                  type="button"
                  className="cap-btn"
                  disabled={refund.pending}
                  aria-label={`Refund ${nameOf(o)}`}
                  onClick={(e) => refunding.ask(o, e.currentTarget)}
                >
                  Refund
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="cap-text" data-tone="dim">
          No seat has been paid for yet.
        </p>
      )}
      {list.hasNextPage ? (
        <div>
          <button
            type="button"
            className="cap-btn"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            Show more
          </button>
        </div>
      ) : null}
      <FormError error={refund.error} />
      <ConfirmDialog
        open={asked !== null}
        title={`Refund ${asked ? nameOf(asked) : "this reader"}?`}
        body={[
          "The money goes back to their card, and your share of it is taken back from what you are owed.",
          asked?.price.kind === "monthly"
            ? "Their newest payment is returned and the monthly payment stops."
            : "Their seat in the read ends.",
        ]}
        action="Refund"
        cancelLabel="Keep it"
        perform={async () => must(asked && (await refund.run(asked.id)))}
        {...refunding.props}
      />
    </div>
  );
}
