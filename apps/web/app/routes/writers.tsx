// The writers' front page: releases by when their first chapter opened, and the ones rising now. The formula is on the page.
import { personName } from "@foxing/client/read-words";
import { useWritersIndex, WRITERS_WORDS } from "@foxing/client/writers";
import { views } from "@foxing/core";
import type { WriterRelease } from "@foxing/types";
import { ButtonLink, Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState, PageHeader } from "~/components/ui";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { loaderBase } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/writers";
import "~/styles/clubs.css";
import { requireOpen } from "~/lib/open.server";

export async function loader({ context, request }: Route.LoaderArgs) {
  requireOpen("writers");
  const { db, env } = loaderBase(context, request);
  const user = await sessionUserFromRequest(request, env);
  return views.writersIndex(db, user?.id ?? null);
}

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Writers",
    description:
      "New books by writers on Foxing, a chapter at a time. The first chapters are free.",
    pathname: location.pathname,
  });
}

function Releases({
  title,
  note,
  releases,
}: {
  title: string;
  note: string;
  releases: WriterRelease[];
}) {
  if (releases.length === 0) return null;
  return (
    <section className="cap-stack" data-gap="5">
      <div className="cap-stack" data-gap="2">
        <h2 className="cap-title" data-size="3">
          {title}
        </h2>
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {note}
        </p>
      </div>
      <ul className="fx-clubs-grid">
        {releases.map((r) => (
          <li key={r.book.id} className="cap-card cap-stack" data-gap="2">
            <h3 className="cap-title" data-size="5">
              <Link to={`/writers/${r.writer.username}`}>{r.book.title}</Link>
            </h3>
            <p className="cap-text" data-size="small" data-face="ui">
              {personName(r.writer)}
            </p>
            {r.description ? (
              <p className="cap-text cap-clamp" data-size="small" data-lines="3">
                {r.description}
              </p>
            ) : null}
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              Newest chapter <Time at={r.lastOpenedAt} format="date" />
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Writers({ loaderData }: Route.ComponentProps) {
  const { newest, rising } = useWritersIndex(loaderData).data;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <PageHeader title="Writers" actions={<ButtonLink to="/write">Share your own</ButtonLink>} />
        {newest.length === 0 ? <EmptyState title={WRITERS_WORDS.none} /> : null}
        <Releases title="Rising" note={WRITERS_WORDS.rising} releases={rising} />
        <Releases title="New" note={WRITERS_WORDS.newest} releases={newest} />
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
