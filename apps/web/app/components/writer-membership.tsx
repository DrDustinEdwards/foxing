// What a visitor does on a writer's page: become a member or stop, share an email as a follower, and say they are 18 for a page for adults.
import { useCancelOrder } from "@foxing/client";
import { money, personName, priceWords } from "@foxing/client/read-words";
import { useShareEmail } from "@foxing/client/writers";
import type { MySeat, WriterPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { GiveForm } from "./clubs/club-money";
import { ConfirmAdult, FOR_ADULTS, Join, TO_PAY } from "./reads/join";
import { Leave } from "./reads/members";
import { FormError } from "./ui";
import { UpdateCard } from "./update-card";

const reload = () => window.location.reload();

function Member({ page, seat }: { page: WriterPage; seat: MySeat }) {
  const stop = useCancelOrder();
  const { order } = seat;
  const until = order?.endsAtPeriodEnd ? order.periodEnd : null;
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <p className="cap-text">
        {until ? (
          <>
            You are a member until <Time at={until} format="date" />. You will not be charged again.
          </>
        ) : (
          `You are a member${order ? `, at ${money(order.price.cents, order.price.currency)} a month` : ""}.`
        )}
      </p>
      {seat.status === "past_due" ? <UpdateCard what="your membership" /> : null}
      {until ? null : order ? (
        <button
          type="button"
          className="cap-btn"
          disabled={stop.pending}
          onClick={() => void stop.run(order.id)}
        >
          Stop at the end of the month
        </button>
      ) : (
        <Leave readId={page.id} label="Leave" onLeft={reload} />
      )}
      <FormError error={stop.error} />
    </div>
  );
}

/** `loginHref` is null for a signed-in reader. Shows nothing where there is no membership and never was one for this reader. */
export function Membership({ page, loginHref }: { page: WriterPage; loginHref: string | null }) {
  const { seat, adult } = page.viewer;
  const member = seat?.status === "active" || seat?.status === "past_due";
  if (!page.price && !member) return null;
  return (
    <section className="cap-card cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        Membership
      </h2>
      {member ? (
        <Member page={page} seat={seat} />
      ) : (
        <>
          <p className="cap-text">
            Members read each chapter the day it opens. {priceWords(page.price)}.
          </p>
          {loginHref ? (
            <Link to={loginHref} className="cap-btn" data-variant="primary">
              Sign in to join
            </Link>
          ) : (
            <Join
              id={page.id}
              what="writer"
              price={page.price}
              adultsOnly={page.adultsOnly}
              canJoin={page.isOpen}
              seat={seat}
              adult={adult}
            />
          )}
        </>
      )}
    </section>
  );
}

/** A one-time payment to the writer, for a member or anyone else. It buys nothing. */
export function Support({ page, loginHref }: { page: WriterPage; loginHref: string | null }) {
  if (!page.takesSupport) return null;
  return (
    <section className="cap-card cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        Support {personName(page.writer)}
      </h2>
      {loginHref ? (
        <Link to={loginHref} className="cap-btn">
          Sign in to give
        </Link>
      ) : page.viewer.adult ? (
        <GiveForm readId={page.id} label="Give" />
      ) : (
        <ConfirmAdult why={TO_PAY} onConfirmed={reload} />
      )}
    </section>
  );
}

/** On a page for adults, a reader who has not said they are one reads nothing yet. */
export function AdultsOnly({ page, loginHref }: { page: WriterPage; loginHref: string | null }) {
  if (!page.adultsOnly || page.viewer.adult || page.viewer.isOwner) return null;
  if (loginHref)
    return (
      <p className="cap-text">
        {FOR_ADULTS.writer} <Link to={loginHref}>Sign in</Link> to read it.
      </p>
    );
  return <ConfirmAdult why={FOR_ADULTS.writer} onConfirmed={reload} />;
}

/** A follower's email is the writer's only when the follower ticks this, and they must be 18. */
export function ShareEmail({ page }: { page: WriterPage }) {
  const share = useShareEmail();
  const [asking, setAsking] = useState(false);
  const name = personName(page.writer);

  if (asking && !page.viewer.adult)
    return (
      <ConfirmAdult
        why="Sharing your email needs you to be 18 or over."
        onConfirmed={() => {
          setAsking(false);
          void share.run({ writerId: page.writer.id, shareEmail: true });
        }}
      />
    );
  return (
    <div className="cap-stack" data-gap="2">
      <label
        className="cap-text cap-cluster"
        data-size="small"
        data-tone="muted"
        data-face="ui"
        data-gap="3"
      >
        <input
          type="checkbox"
          className="fx-club-new-input-2"
          checked={page.viewer.sharesEmail}
          disabled={share.pending}
          onChange={(e) =>
            page.viewer.adult
              ? void share.run({ writerId: page.writer.id, shareEmail: e.target.checked })
              : setAsking(true)
          }
        />
        Share my email with {name}, who can then write to me outside Foxing
      </label>
      <FormError error={share.error} />
    </div>
  );
}
