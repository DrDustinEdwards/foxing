// What the people a reader follows have been doing, a row each: the feed's whole list and Today's newest few.
import { activityText } from "@foxing/client";
import type { FeedRow } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Avatar } from "../ui";
import { bookHref } from "~/lib/book-href";

export function FeedRows({ rows }: { rows: FeedRow[] }) {
  return (
    <ul className="cap-stack" data-gap="4">
      {rows.map((row) =>
        row.kind === "follower" ? (
          <li key={`f-${row.id}`} className="py-3 fx-ui-muted fx-feed-card">
            {row.actorLabel}
          </li>
        ) : (
          <li key={`a-${row.id}`} className="items-start cap-card fx-feed-card-2">
            <Avatar
              src={row.actor?.avatarUrl ?? null}
              name={row.actor?.displayName ?? row.actor?.username ?? "Reader"}
              size="sm"
            />
            <div className="cap-stack fx-feed-box" data-gap="1" data-align="start">
              <p className="cap-text" data-tone="muted">
                {row.actor ? (
                  <Link to={`/u/${row.actor.username}`} className="fx-feed-link">
                    {row.actor.displayName ?? row.actor.username}
                  </Link>
                ) : (
                  <span className="cap-text" data-tone="ink" data-weight="strong">
                    Someone
                  </span>
                )}{" "}
                {activityText(row)}
              </p>
              {row.book ? (
                <Link to={bookHref(row.book.slug)} className="fx-mono-dim fx-feed-link-2">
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
