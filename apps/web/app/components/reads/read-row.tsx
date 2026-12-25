import { readLine } from "@foxing/client/read-words";
import type { ReadCard } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { readPath } from "~/lib/book-href";
import "~/styles/clubs.css";

/** A read in a list: its title, its book, and the line of who leads it and where it stands. */
export function ReadRow({ read }: { read: ReadCard }) {
  return (
    <Link to={readPath(read)}>
      <div className="cap-card cap-stack" data-gap="2">
        <h3 className="cap-title" data-size="5">
          {read.title}
        </h3>
        {read.book ? (
          <p className="fx-prose-muted cap-clamp">
            {read.book.title} by {read.book.author}
          </p>
        ) : null}
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {readLine(read)}
        </p>
      </div>
    </Link>
  );
}
