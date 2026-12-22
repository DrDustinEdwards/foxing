import { useCreateRelease } from "@foxing/client";
import type { RightsBasis } from "@foxing/types";
import { useHydrated } from "capsomer/react/hooks";
import { useNavigate } from "react-router";
import { PageShell } from "~/components/page-shell";
import {
  AiAllowed,
  DetailsFields,
  LanguageField,
  RightsFields,
  submitted,
} from "~/components/release-fields";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/write-new";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { profile } = await requireProfile(env, request);
  return { name: profile.displayName ?? "" };
}

export function meta() {
  return noindexPageMeta("Start a book | Foxing");
}

export default function WriteNew({ loaderData }: Route.ComponentProps) {
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const { run, pending, error } = useCreateRelease();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const { text, ticked } = submitted(e);
    const r = await run({
      title: text("title"),
      author: text("author") || undefined,
      description: text("description") || undefined,
      language: text("language") || "en",
      aiAllowed: ticked("aiAllowed"),
      rights: { basis: text("basis") as RightsBasis, statement: text("statement") },
    });
    if (r) void navigate(`/write/${r.release.book.id}`);
  }

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <h1 className="cap-title" data-size="1">
          Start a book
        </h1>

        <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="5">
          <DetailsFields author={loaderData.name} />
          <LanguageField />
          <div className="cap-stack" data-gap="2">
            <AiAllowed />
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              It explains passages and recaps chapters a reader has finished. It never writes or
              changes your text. Off unless you tick it.
            </p>
          </div>

          <fieldset className="cap-stack" data-gap="3">
            <legend className="fx-club-new-field">Your right to share it</legend>
            <RightsFields />
          </fieldset>

          <FormError error={error} />

          <button
            type="submit"
            disabled={pending || !hydrated}
            className="cap-btn"
            data-variant="primary"
          >
            {pending ? "Saving..." : "Save"}
          </button>
        </form>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
