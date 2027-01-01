// Bring a reading record over from Goodreads or StoryGraph. The file is read in the browser and its books go up a few at a time; a
// book Foxing does not carry is kept on the shelves all the same. A reader in a book club may send the books they want to read on
// to the club's want list.
import { useApi } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { views } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { useState } from "react";
import { FileButton } from "~/components/file-button";
import { PageShell } from "~/components/page-shell";
import { Container, FormError, PageHeader } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/import";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, user } = await requireProfile(context, request);
  const mine = await views.myBookClubs(db, user.id);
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
    setProgress({ done: 0, total: 0 });
    try {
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
      setProblem(sent.error);
      setOutcome({ lines: shelf.shelfImportWords(sent.result), stopped: !!sent.error });
    } catch {
      setProblem("The file could not be read. Reload the page and choose it again.");
    } finally {
      setProgress(null);
    }
  };

  return (
    <PageShell>
      <Container>
        <PageHeader title="Import your books" />
        <div className="cap-stack" data-gap="5">
          <p className="cap-text">
            Bring your shelves, finish dates, ratings, and reviews from Goodreads or StoryGraph.
            Reviews come in private. A book Foxing does not carry comes in with its cover and
            details when Open Library knows it, and by title and author when it does not. A long
            list takes a few minutes, so keep this page open.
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
            <FileButton
              accept=".csv,text/csv"
              pending={pending}
              onFile={(file) => void choose(file)}
            >
              {pending ? "Importing..." : "Choose the file"}
            </FileButton>
          </div>
          <div className="cap-stack" data-gap="2" aria-live="polite">
            {progress?.total ? (
              <>
                <progress max={progress.total} value={progress.done} />
                <p className="cap-text" data-face="ui">
                  {progress.done} of {count(progress.total, "book")}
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
