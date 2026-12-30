import { useCreateBookClub, useStartClubRead } from "@foxing/client/book-clubs";
import { newClubFrom } from "@foxing/client/club-form";
import { catalogRepo } from "@foxing/core";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { ButtonLink, Link } from "capsomer/react/link";
import { useHydrated } from "capsomer/react/hooks";
import { useState } from "react";
import { data, useNavigate } from "react-router";
import { ClubFields, clubDraftFrom } from "~/components/clubs/club-fields";
import { PageShell } from "~/components/page-shell";
import { Container, FormError } from "~/components/ui";
import { clubPageHeaders } from "~/lib/loader.server";
import { openPage } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/club-new";

/** `?book=<slug>` is the club's first book, already chosen. A visitor is told what a club is before being asked for an account. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, userId, url } = await openPage(context, request);
  const slug = url.searchParams.get("book");
  const found = slug ? await catalogRepo.getPublicBook(db, slug) : null;
  const book = found?.slug
    ? { id: found.id, slug: found.slug, title: found.title, author: found.author }
    : null;
  return data({ book, signedIn: !!userId }, { headers: clubPageHeaders(!!userId) });
}

export const headers: Route.HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

export function meta() {
  return noindexPageMeta("Start a book club | Foxing");
}

type FirstBook = Route.ComponentProps["loaderData"]["book"];

function AboutClubs({ book }: { book: FirstBook }) {
  const next = book ? `/clubs/new?${new URLSearchParams({ book: book.slug })}` : "/clubs/new";
  return (
    <>
      <ul className="cap-text cap-stack" data-gap="3">
        <li>Each chapter has its own talk, covered until you have read that far.</li>
        <li>Everyone reads at their own speed, or on dates you set.</li>
        <li>You send one link to invite people. They can read any copy they have.</li>
      </ul>
      <div className="cap-cluster" data-gap="4" data-align="center">
        <ButtonLink to={`/signup?${new URLSearchParams({ next })}`} variant="primary">
          Create a free account to start
        </ButtonLink>
        <Link to={signInHref(next)} className="fx-ui-accent">
          I have an account
        </Link>
      </div>
    </>
  );
}

export default function ClubNew({ loaderData: { book, signedIn } }: Route.ComponentProps) {
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const { run, pending, error } = useCreateBookClub();
  const start = useStartClubRead();
  const [problem, setProblem] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = newClubFrom(clubDraftFrom(new FormData(e.currentTarget)));
    setProblem(typeof input === "string" ? input : null);
    if (typeof input === "string") return;
    const made = await run(input);
    if (!made) return;
    // A book that could not be started is picked again on the club's own page.
    if (book) await start.run({ clubId: made.club.id, bookId: book.id });
    void navigate(`/clubs/${made.club.slug ?? made.club.id}`);
  }

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="3">
          <h1 className="cap-title" data-size="1">
            Start a book club
          </h1>
          <p className="cap-text" data-tone="muted">
            {book
              ? `A group that reads one book after another, starting with ${book.title} by ${book.author}.`
              : "A group that reads one book after another. You pick the first book once the club is made, and everyone in it reads at their own speed unless you set dates."}
          </p>
        </div>
        {signedIn ? (
          <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="5">
            <ClubFields />
            <FormError error={problem ?? error} />
            <button
              type="submit"
              disabled={pending || start.pending || !hydrated}
              className="cap-btn"
              data-variant="primary"
            >
              {pending || start.pending ? "Starting..." : "Start the club"}
            </button>
          </form>
        ) : (
          <AboutClubs book={book} />
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
