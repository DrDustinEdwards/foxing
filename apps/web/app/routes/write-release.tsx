import { useRelease } from "@foxing/client";
import { releasesDomain } from "@foxing/core";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { PageShell } from "~/components/page-shell";
import { ChapterEditor, ChapterRow, ImportEpub } from "~/components/release-chapters";
import { WriteHeading } from "~/components/release-fields";
import { DetailsForm, KEPT, RemoveBook, RightsForm } from "~/components/release-forms";
import { ReleaseOnPage } from "~/components/release-on-page";
import { Container } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import { gated } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/write-release";
import "~/styles/clubs.css";
import { requireOpen } from "~/lib/open.server";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  requireOpen("write/:id");
  const { db, user } = await requireProfile(context, request);
  // Not found for anyone but the writer: core answers with a 404 DomainError.
  return { release: await gated(() => releasesDomain.getRelease(db, user.id, params.id)) };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${loaderData?.release.book.title ?? "Book"} | Foxing`);
}

export default function WriteRelease({ loaderData, params }: Route.ComponentProps) {
  const release = useRelease(params.id, loaderData.release).data;
  const withdrawn = release.withdrawnAt !== null;
  const [adding, setAdding] = useState(false);

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <WriteHeading title={release.book.title}>{release.book.author}</WriteHeading>

        {withdrawn ? (
          <p className="cap-banner" data-tone="crit" role="status">
            This book was withdrawn on <Time at={release.withdrawnAt} format="date" />. It takes no
            new readers and can't be changed. {KEPT}
          </p>
        ) : null}

        <section className="cap-stack" data-gap="4">
          <h2 className="cap-title" data-size="2">
            Chapters
          </h2>
          {release.chapters.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              None yet.
            </p>
          ) : (
            <ol className="divided">
              {release.chapters.map((c, i) => (
                <ChapterRow
                  key={c.id}
                  releaseId={release.book.id}
                  chapters={release.chapters}
                  at={i}
                  locked={withdrawn}
                />
              ))}
            </ol>
          )}

          {withdrawn ? null : adding ? (
            <ChapterEditor
              releaseId={release.book.id}
              chapter={null}
              onDone={() => setAdding(false)}
            />
          ) : (
            <div>
              <button type="button" className="cap-btn" onClick={() => setAdding(true)}>
                Add a chapter
              </button>
            </div>
          )}

          {!withdrawn && (release.chapters.length === 0 || release.importStatus === "preparing") ? (
            <ImportEpub release={release} />
          ) : null}

          {release.chaptersReady > 0 ? (
            <p className="cap-text" data-size="small" data-face="ui">
              <a href={`/api/v1/releases/${release.book.id}/epub`} download>
                Download the EPUB
              </a>
              {" · "}
              <a href={`/api/v1/releases/${release.book.id}/text`} download>
                Download the text
              </a>
            </p>
          ) : null}
        </section>

        {withdrawn ? null : (
          <>
            <ReleaseOnPage release={release} />
            <DetailsForm release={release} />
            <RightsForm release={release} />
            <RemoveBook release={release} />
          </>
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
