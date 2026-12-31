// Connect an assistant to the reader's account. The reader makes the key here and carries it over themselves, so a link from someone
// else can never connect anything (core domain/connections.ts).
import { useStartConnection } from "@foxing/client";
import { CONNECTION_LABELS, type ConnectionApp } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { useHydrated } from "capsomer/react/hooks";
import { useState } from "react";
import { redirect, useRevalidator } from "react-router";
import { CopyButton } from "~/components/copy-button";
import { PageShell } from "~/components/page-shell";
import { Container, FormError, PageHeader } from "~/components/ui";
import { isFreshSession } from "~/lib/auth.server";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import { signInFrom } from "~/lib/sign-in-path";
import type { Route } from "./+types/connect";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = await requireProfile(context, request);
  // A key outlives this sign-in, so making one needs a sign-in from the last 10 minutes.
  if (!(await isFreshSession(request, env))) throw redirect(signInFrom(request));
  return null;
}

export function meta() {
  return noindexPageMeta("Connect Grok | Foxing");
}

const APP: ConnectionApp = "grok";
const NAME = CONNECTION_LABELS[APP];

export default function Connect() {
  const start = useStartConnection();
  const { revalidate } = useRevalidator();
  const hydrated = useHydrated();
  const [key, setKey] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  async function make() {
    const made = await start.run({ app: APP });
    if (made) setKey(made.key);
    // Open past the 10 minutes: the loader sends them to sign in and back.
    else await revalidate();
  }

  return (
    <PageShell>
      <Container className="measure-prose cap-stack" data-gap="6">
        <PageHeader title={`Connect ${NAME}`} />
        {key ? (
          <section className="cap-card cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="4">
              Copy your key, then go back to {NAME}
            </h2>
            <p className="cap-text" data-size="small" data-face="ui">
              Paste it into the private box Foxing Reader shows you, and choose Save securely. Do
              not send it as a message.
            </p>
            <input
              readOnly
              aria-label="Your key"
              className="cap-input fx-full"
              value={key}
              onFocus={(e) => e.target.select()}
            />
            <div>
              <CopyButton text={key} onSaid={setSaid} />
            </div>
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" role="status">
              {said ??
                "This is the only time it is shown. Anyone who has it can see your books and notes and add to them."}
            </p>
          </section>
        ) : (
          <>
            <p className="cap-text">
              <Link to="/foxing-reader">Foxing Reader</Link> on {NAME} can keep your page, your
              shelves, your stars, and your notes in your Foxing account, so they are the same
              wherever you read.
            </p>
            <ul className="cap-stack" data-gap="2">
              <li>
                It can see your books, ratings, notes, goals, and reading record, and add to them.
              </li>
              <li>
                Its notes and ratings are private to you. Your shelves follow your own privacy
                settings. It cannot delete anything.
              </li>
              <li>It never sees your email address, messages, clubs, or payments.</li>
            </ul>
            <div>
              <button
                type="button"
                className="cap-btn"
                data-variant="primary"
                disabled={!hydrated || start.pending}
                onClick={() => void make()}
              >
                {start.pending ? "Making your key..." : "Get my key"}
              </button>
            </div>
          </>
        )}
        <FormError error={start.error} />
        <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
          Turn it off at any time in <Link to="/settings">Settings</Link>.
        </p>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
