// What the people a reader follows have been doing, a row each: the feed's whole list and Today's newest few.
import { activityText } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import type { FeedRow } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Avatar } from "../ui";
import { bookHref } from "~/lib/book-href";

export function FeedRows({ rows }: { rows: FeedRow[] }) {
  return (
    <ul className="cap-stack" data-gap="4">
      {rows.map((row) =>
        row.kind === "follower" ? (
          <li key={`f-${row.id}`} className="fx-row fx-ui-muted">
            {row.actorLabel}
          </li>
        ) : (
          <li key={`a-${row.id}`} className="items-start cap-card fx-card-row">
            <Avatar src={row.actor?.avatarUrl ?? null} name={personName(row.actor)} size="sm" />
            <div className="cap-stack fx-feed-box" data-gap="1" data-align="start">
              <p className="cap-text" data-tone="muted">
                {row.actor ? (
                  <Link to={`/u/${row.actor.username}`} className="fx-feed-link">
                    {personName(row.actor)}
                  </Link>
                ) : (
                  <span className="cap-text" data-tone="ink" data-weight="strong">
                    Someone
                  </span>
                )}{" "}
                {activityText(row)}
              </p>
              {row.book ? (
                <Link to={bookHref(row.book.slug)} className="fx-small-dim fx-feed-link-2">
                  {row.book.title}
                </Link>
              ) : null}
            </div>
          </li>
        ),
      )}
    </ul>
  );
}
