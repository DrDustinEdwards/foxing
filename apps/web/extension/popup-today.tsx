// On a page that is not about a book, the toolbar window shows what the reader has to read today on Foxing.
import { useToday } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { readPath } from "~/lib/book-href";
import { SignedIn } from "./signed-in";
import { FOXING } from "./site";

const outside = { target: "_blank", rel: "noopener" };

export function Today() {
  return (
    <SignedIn ask="Open a book’s page in a store to save it or send it to your book club. Sign in to Foxing to see today’s reading here.">
      {() => <Reads />}
    </SignedIn>
  );
}

function Reads() {
  const today = useToday().data;
  if (!today) return null;
  if (today.reads.length === 0)
    return (
      <div className="cap-stack" data-gap="2" data-align="start">
        <p className="cap-text" data-size="small" data-face="ui">
          Nothing to read today. Open a book’s page in a store to save it or send it to your book
          club.
        </p>
        <a className="cap-btn" data-variant="primary" href={`${FOXING}/books`} {...outside}>
          Browse the books
        </a>
      </div>
    );
  return (
    <section className="cap-stack" data-gap="3">
      <h1 className="fx-small-dim">Today</h1>
      {today.reads.map(({ read, chapter, continueWith, behind }) => {
        const next = continueWith ?? chapter;
        return (
          <div key={read.id} className="cap-stack" data-gap="1">
            <h2 className="fx-item-title">{read.book.title}</h2>
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              {[next?.title, behind > 0 ? `${count(behind, "chapter")} behind` : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <div>
              <a
                className="cap-btn"
                data-variant="primary"
                data-size="sm"
                aria-label={`Continue reading ${read.book.title}`}
                href={`${FOXING}${readPath(read)}`}
                {...outside}
              >
                Continue reading
              </a>
            </div>
          </div>
        );
      })}
    </section>
  );
}
