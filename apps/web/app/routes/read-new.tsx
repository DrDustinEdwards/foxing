import { useCreateRead } from "@foxing/client";
import { useStartClubRead } from "@foxing/client/book-clubs";
import { fieldsProblem, newReadFrom } from "@foxing/client/read-form";
import { createDb, views } from "@foxing/core";
import { useHydrated } from "capsomer/react/hooks";
import { useState } from "react";
import { Link } from "capsomer/react/link";
import { useNavigate } from "react-router";
import { PageShell } from "~/components/page-shell";
import { ReadFields } from "~/components/reads/read-fields";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { formFields } from "~/lib/read-form";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/read-new";

/** `?club=<slug>` is a book club picking its next book: only the people who run the club may. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const env = context.get(cloudflareContext).env;
  const { profile } = await requireProfile(env, request);
  const slug = new URL(request.url).searchParams.get("club");
  if (!slug) return { club: null };
  const page = await views.bookClubPage(createDb(env.DB), slug, profile.id);
  if (page?.view !== "member" || !page.leading) throw new Response("Not found", { status: 404 });
  return { club: { id: page.club.id, slug: page.club.slug, name: page.club.name } };
}

export function meta() {
  return noindexPageMeta("Start a read | Foxing");
}

export default function ReadNew({ loaderData: { club } }: Route.ComponentProps) {
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const create = useCreateRead();
  const startInClub = useStartClubRead();
  const { pending, error } = club ? startInClub : create;
  const [problem, setProblem] = useState<string | null>(null);

  /** The club's next book. The server names the read after the book and keeps the club's time zone and who can find it. */
  async function pick(typed: ReturnType<typeof formFields>, clubId: string) {
    const wrong = typed.book
      ? fieldsProblem({ ...typed, title: typed.title || "-" })
      : "Choose the book.";
    setProblem(wrong);
    if (wrong || !typed.book) return;
    const {
      title,
      visibility: _club,
      timezone: _clubs,
      bookId: _book,
      ...rest
    } = newReadFrom(typed, "");
    const made = await startInClub.run({
      clubId,
      bookId: typed.book.id,
      ...(title ? { title } : {}),
      ...rest,
    });
    if (!made) return;
    const path = `/reads/${made.read.slug ?? made.read.id}`;
    // A read at everyone's own pace is published at once; a dated one waits on its schedule.
    void navigate(made.read.publishedAt ? path : `${path}/lead`);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // The read keeps its leader's zone: chapters open by that clock.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const typed = formFields(new FormData(e.currentTarget));
    if (club) return pick(typed, club.id);
    setProblem(fieldsProblem(typed));
    if (fieldsProblem(typed)) return;
    const made = await create.run(newReadFrom(typed, zone));
    if (made) void navigate(`/reads/${made.read.slug ?? made.read.id}/lead`);
  }

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="3">
          <h1 className="cap-title" data-size="1">
            {club ? "Pick our next book" : "Start a read"}
          </h1>
          <p className="cap-text" data-tone="muted">
            {club ? (
              <>
                The next book for <Link to={`/clubs/${club.slug}`}>{club.name}</Link>. Everyone
                reads at their own pace unless you set dates.
              </>
            ) : (
              "One book, read a chapter at a time, led by you. It stays a draft that only you see until you publish it."
            )}
          </p>
        </div>
        <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="5">
          <ReadFields club={!!club} />
          <FormError error={problem ?? error} />
          <button
            type="submit"
            disabled={pending || !hydrated}
            className="cap-btn"
            data-variant="primary"
          >
            {pending ? "Starting..." : club ? "Start reading it" : "Start the draft"}
          </button>
        </form>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
