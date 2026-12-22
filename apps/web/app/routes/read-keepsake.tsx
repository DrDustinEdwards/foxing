// A read's own copy of its book: everyone's shared notes, chapter by chapter, as far as this reader has read. A plain page with
// no script, so it prints as it reads.
import { views } from "@foxing/core";
import type { ReadNote } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { gated, seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import { personName } from "@foxing/client/read-words";
import { plural } from "@drdustinedwards/site-helpers/text";
import type { Route } from "./+types/read-keepsake";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, viewerId } = await seatViewer(context.get(cloudflareContext).env, request);
  return gated(() => views.readKeepsake(db, viewerId, params.slug));
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(loaderData ? `Our copy of ${loaderData.book.title} | Foxing` : "Foxing");
}

function Note({ note }: { note: ReadNote }) {
  return (
    <li className="cap-stack" data-gap="2" data-reply={note.parentId ? "" : undefined}>
      {note.quote ? <blockquote className="fx-keepsake-quote">{note.quote}</blockquote> : null}
      {note.body ? <p className="cap-text">{note.body}</p> : null}
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {personName(note.author)}
      </p>
    </li>
  );
}

export default function ReadKeepsake({ loaderData: page }: Route.ComponentProps) {
  const home = `/reads/${page.read.slug ?? page.read.id}`;
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="4">
          <p data-print="hide">
            <Link to={home} className="fx-club-thread-link">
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
              <ul className="cap-stack fx-keepsake-notes" data-gap="5">
                {chapter.notes.map((note) => (
                  <Note key={note.id} note={note} />
                ))}
              </ul>
            </section>
          ))
        )}
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" data-print="hide">
          {page.closed > 0
            ? `${plural(page.closed, "chapter")} still closed to you. Their notes join this copy as you finish them. `
            : ""}
          To keep it on paper, print this page.
        </p>
      </Container>
    </PageShell>
  );
}
