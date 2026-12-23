// What a read or club has earned, and each payment. The leader's, and a member's they let see it, who cannot refund.
import { useReadEarnings, useRefundOrder } from "@foxing/client";
import {
  earningsNote,
  earningsRows,
  refundAsk,
  type Sale,
  saleLine,
} from "@foxing/client/earnings";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { must } from "~/lib/read-form";
import { personName } from "@foxing/client/read-words";
import { FormError, ShowMore } from "../ui";
import "~/styles/clubs.css";

/** `helper` sees the sums and gives nothing back. `writer` is a writer's own page, which has members where a read has seats. */
export function LeadEarnings({
  readId,
  helper,
  writer,
}: {
  readId: string;
  helper?: boolean;
  writer?: boolean;
}) {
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
  const rows = earningsRows(total, writer);
  const asked = refunding.subject;
  const ask = asked && refundAsk(asked);

  return (
    <div className="cap-stack" data-gap="6">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <dl className="cap-stack" data-gap="2">
        {rows.map(({ label, amount, total: isTotal }) => {
          const weight = isTotal ? "strong" : undefined;
          return (
            <div key={label} className="cap-spread" data-gap="4">
              <dt className="cap-text" data-weight={weight}>
                {label}
              </dt>
              <dd className="cap-text" data-weight={weight}>
                {amount}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {earningsNote(total)} <Link to="/payouts">When and how you are paid</Link>
      </p>

      {orders.length > 0 ? (
        <ul className="cap-stack" data-gap="3">
          {orders.map((o) => (
            <li key={o.id} className="cap-spread fx-lead-chapter" data-gap="4" data-align="center">
              <div className="cap-stack" data-gap="1">
                <span className="cap-text">{personName(o.buyer)}</span>
                <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                  {saleLine(o, writer)} · <Time at={o.createdAt} format="exact" />
                </span>
              </div>
              {o.refundableCents > 0 && !helper ? (
                <button
                  type="button"
                  className="cap-btn"
                  disabled={refund.pending}
                  aria-label={`Refund ${personName(o.buyer)}`}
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
          Nothing has been paid yet.
        </p>
      )}
      <ShowMore list={list} />
      <FormError error={refund.error} />
      <ConfirmDialog
        open={asked !== null}
        title={ask?.title ?? "Refund this reader?"}
        body={ask?.body ?? []}
        action="Refund"
        cancelLabel="Keep it"
        perform={async () => must(asked && (await refund.run(asked.id)))}
        {...refunding.props}
      />
    </div>
  );
}
