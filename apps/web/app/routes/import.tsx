// Bring a reading record over from Goodreads or StoryGraph. The file is read in the browser and its books go up a few at a time; a
// book Foxing does not carry is kept on the shelves all the same. A reader in a book club may send the books they want to read on
// to the club's want list.
import { useApi } from "@foxing/client";
import { createDb, views } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { useState } from "react";
import { PageShell } from "~/components/page-shell";
import { Container, FormError, PageHeader } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/import";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const mine = await views.myBookClubs(createDb(env.DB), user.id);
  return {
    clubs: mine.filter((c) => c.seat.status === "active").map((c) => ({ id: c.id, name: c.name })),
  };
}

export function meta() {
  return noindexPageMeta("Import your books | Foxing");
}

type Outcome = { lines: string[]; stopped: boolean };

export default function ImportBooks({ loaderData }: Route.ComponentProps) {
  const { clubs } = loaderData;
  const api = useApi();
  const [clubId, setClubId] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const pending = progress !== null;

  const choose = async (file: File) => {
    setProblem(null);
    setOutcome(null);
    // The file reader and its CSV parser load here, not with the page.
    const shelf = await import("@foxing/client/shelf-file");
    const rows = shelf.readShelfFile(await file.text());
    if (!rows?.length) {
      setProblem(
        "That is not a Goodreads or StoryGraph export. Choose the .csv file they gave you.",
      );
      return;
    }
    const sent = await shelf.sendShelf(
      api,
      rows,
      (done, total) => setProgress({ done, total }),
      clubId || undefined,
    );
    setProgress(null);
    setProblem(sent.error);
    setOutcome({ lines: shelf.shelfImportWords(sent.result), stopped: !!sent.error });
  };

  return (
    <PageShell>
      <Container>
        <PageHeader title="Import your books" />
        <div className="cap-stack" data-gap="5">
          <p className="cap-text">
            Bring your shelves, finish dates, ratings and reviews from Goodreads or StoryGraph.
            Reviews come in private. Books Foxing does not carry are kept on your shelves too.
          </p>
          <ol className="cap-text">
            <li>
              Goodreads: My Books, then Import and export, then Export Library. StoryGraph: Manage
              Account, then Export StoryGraph Library.
            </li>
            <li>Choose the .csv file here.</li>
          </ol>
          {clubs.length > 0 ? (
            <div className="cap-field">
              <label htmlFor="club" className="cap-text" data-size="small" data-face="ui">
                Send the books you want to read to a club's want list too
              </label>
              <NativeSelect
                id="club"
                value={clubId}
                disabled={pending}
                onChange={(e) => setClubId(e.target.value)}
                options={[
                  { value: "", label: "No, only my own shelves" },
                  ...clubs.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </div>
          ) : null}
          <div>
            <label className="cap-btn">
              {pending ? "Importing..." : "Choose the file"}
              <input
                type="file"
                accept=".csv,text/csv"
                hidden
                disabled={pending}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (file) void choose(file);
                }}
              />
            </label>
          </div>
          <div className="cap-stack" data-gap="2" aria-live="polite">
            {progress ? (
              <>
                <progress max={progress.total} value={progress.done} />
                <p className="cap-text" data-face="ui">
                  {progress.done} of {progress.total} books
                </p>
              </>
            ) : null}
            {outcome?.lines.map((line) => (
              <p key={line} className="cap-text">
                {line}
              </p>
            ))}
            {outcome?.stopped ? (
              <p className="cap-text">It stopped part way. Choose the file again to finish.</p>
            ) : null}
            <FormError error={problem} />
            {outcome ? (
              <p>
                <Link to="/library" className="link">
                  Go to your library
                </Link>
              </p>
            ) : null}
          </div>
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
