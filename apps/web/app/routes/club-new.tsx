import type { ReadPrice } from "@foxing/types";
import { useCreateBookClub } from "@foxing/client/book-clubs";
import { useHydrated } from "capsomer/react/hooks";
import { useNavigate } from "react-router";
import { ClubFields, clubFieldsFrom } from "~/components/clubs/club-fields";
import { PageShell } from "~/components/page-shell";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/club-new";

export async function loader({ context, request }: Route.LoaderArgs) {
  await requireProfile(context.get(cloudflareContext).env, request);
  return null;
}

export function meta() {
  return noindexPageMeta("Start a book club | Foxing");
}

export default function ClubNew() {
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const { run, pending, error } = useCreateBookClub();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Making a club leaves an empty box out; only a change clears one.
    const fields = clubFieldsFrom(new FormData(e.currentTarget));
    const made = await run(
      Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null)) as typeof fields & {
        about?: string;
        goalBooks?: number;
        rules?: string;
        welcome?: string;
        price?: ReadPrice;
      },
    );
    if (made) void navigate(`/clubs/${made.club.slug ?? made.club.id}`);
  }

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="3">
          <h1 className="cap-title" data-size="1">
            Start a book club
          </h1>
          <p className="cap-text" data-tone="muted">
            A group that reads one book after another. You pick the first book once the club is
            made, and everyone in it reads at their own speed unless you set dates.
          </p>
        </div>
        <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="5">
          <ClubFields />
          <FormError error={error} />
          <button
            type="submit"
            disabled={pending || !hydrated}
            className="cap-btn"
            data-variant="primary"
          >
            {pending ? "Starting..." : "Start the club"}
          </button>
        </form>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
