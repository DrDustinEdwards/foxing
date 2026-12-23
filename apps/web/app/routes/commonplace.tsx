import { allMyNotes } from "@foxing/core";
import { NotesPage } from "~/components/annotations-by-book";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/commonplace";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Commonplace | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, user } = await requireProfile(context, request);
  return { notes: await allMyNotes(db, user.id, ["commonplace", "note"]) };
}

export default function Commonplace({ loaderData }: Route.ComponentProps) {
  return (
    <NotesPage
      title="Commonplace"
      none="Nothing saved yet."
      search="Search notes and passages"
      notes={loaderData.notes}
      renderItem={(e) => (
        <>
          {e.quote ? (
            <blockquote className="italic fx-commonplace-quote">{e.quote}</blockquote>
          ) : null}
          {e.body ? <p className="fx-commonplace-text">{e.body}</p> : null}
          {e.chapterTitle ? <p className="fx-commonplace-text-2">{e.chapterTitle}</p> : null}
        </>
      )}
    />
  );
}

export const handle = { hydrate: true };
