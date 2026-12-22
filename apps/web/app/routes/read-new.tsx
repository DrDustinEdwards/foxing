import { useCreateRead } from "@foxing/client";
import { fieldsProblem, newReadFrom } from "@foxing/client/read-form";
import { useHydrated } from "capsomer/react/hooks";
import { useState } from "react";
import { useNavigate } from "react-router";
import { PageShell } from "~/components/page-shell";
import { ReadFields } from "~/components/reads/read-fields";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { formFields } from "~/lib/read-form";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/read-new";

export async function loader({ context, request }: Route.LoaderArgs) {
  await requireProfile(context.get(cloudflareContext).env, request);
  return null;
}

export function meta() {
  return noindexPageMeta("Start a read | Foxing");
}

export default function ReadNew() {
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const { run, pending, error } = useCreateRead();
  const [problem, setProblem] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // The read keeps its leader's zone: chapters open by that clock.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const typed = formFields(new FormData(e.currentTarget));
    setProblem(fieldsProblem(typed));
    if (fieldsProblem(typed)) return;
    const made = await run(newReadFrom(typed, zone));
    if (made) void navigate(`/reads/${made.read.slug ?? made.read.id}/lead`);
  }

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="3">
          <h1 className="cap-title" data-size="1">
            Start a read
          </h1>
          <p className="cap-text" data-tone="muted">
            One book, read a chapter at a time, led by you. It stays a draft that only you see until
            you publish it.
          </p>
        </div>
        <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="5">
          <ReadFields />
          <FormError error={problem ?? error} />
          <button
            type="submit"
            disabled={pending || !hydrated}
            className="cap-btn"
            data-variant="primary"
          >
            {pending ? "Starting..." : "Start the draft"}
          </button>
        </form>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
