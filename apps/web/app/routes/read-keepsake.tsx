// A read's own copy of its book: everyone's shared notes, chapter by chapter, as far as this reader has read. It has no parts
// that open or load later, so it prints as it reads.
import { closedChapters } from "@foxing/client/talk-words";
import { views } from "@foxing/core";
import type { ReadNote } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState } from "~/components/ui";
import { gated, seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import { personName } from "@foxing/client/read-words";
import { readPath } from "~/lib/book-href";
import type { Route } from "./+types/read-keepsake";
import "~/styles/clubs.css";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, viewerId } = await seatViewer(context, request);
  return gated(() => views.readKeepsake(db, viewerId, params.slug));
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(loaderData ? `Our copy of ${loaderData.book.title} | Foxing` : "Foxing");
}

function Note({ note }: { note: ReadNote }) {
  return (
    <li className={`cap-stack${note.parentId ? " fx-reply" : ""}`} data-gap="2">
      {note.quote ? <blockquote className="fx-keepsake-quote">{note.quote}</blockquote> : null}
      {note.body ? <p className="cap-text">{note.body}</p> : null}
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {personName(note.author)}
      </p>
    </li>
  );
}

export default function ReadKeepsake({ loaderData: page }: Route.ComponentProps) {
  const home = readPath(page.read);
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="4">
          <p data-print="hide">
            <Link to={home} className="fx-ui-accent">
              &larr; {page.read.title}
            </Link>
          </p>
          <h1 className="fx-club-thread-title">Our copy of {page.book.title}</h1>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {[
              page.book.author,
              page.read.title,
              page.people.length ? `Notes by ${page.people.join(", ")}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {page.chapters.length === 0 ? (
          <EmptyState title="Nobody has shared a note in the chapters you have finished." />
        ) : (
          page.chapters.map((chapter) => (
            <section key={chapter.chapterId} className="cap-stack" data-gap="4">
              <h2 className="cap-title" data-size="3">
                {chapter.title}
              </h2>
              <ul className="cap-stack" data-gap="5">
                {chapter.notes.map((note) => (
                  <Note key={note.id} note={note} />
                ))}
              </ul>
            </section>
          ))
        )}
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" data-print="hide">
          {page.closed > 0 ? `${closedChapters(page.closed)} ` : ""}
          To keep it on paper, print this page.
        </p>
      </Container>
    </PageShell>
  );
}
