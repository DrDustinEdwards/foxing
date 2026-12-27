// On Amazon's Kindle notebook page, the toolbar window brings the open book's highlights into the reader's commonplace book.
import { useApi } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { useMutation } from "@tanstack/react-query";
import { FormError } from "~/components/ui";
import type { Notebook } from "./messages";
import { bookSource, keepQuotes, sameId } from "./quotes";
import { SignedIn } from "./signed-in";
import { FOXING } from "./site";

export function Highlights({ notebook }: { notebook: Notebook }) {
  return (
    <>
      <div className="cap-stack" data-gap="1">
        <h1 className="fx-item-title">{notebook.title}</h1>
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {notebook.author}
        </p>
      </div>
      {notebook.highlights.length === 0 ? (
        <p className="cap-text" data-size="small" data-face="ui">
          This book has no highlights on the page. Pick a book with highlights in the list there.
        </p>
      ) : (
        <SignedIn ask="Sign in to Foxing to bring your Kindle highlights into your commonplace book.">
          {(me) => <Bring notebook={notebook} readerId={me.user.id} />}
        </SignedIn>
      )}
    </>
  );
}

function Bring({ notebook, readerId }: { notebook: Notebook; readerId: string }) {
  const api = useApi();
  const bring = useMutation({
    mutationFn: async () =>
      keepQuotes(
        (path, body) => api.post(path, body),
        await Promise.all(
          notebook.highlights.map(async ({ quote, note, location }) => ({
            // The same highlight is the same note each time, whatever is later written on it at Amazon, so the button can be pressed
            // again as the highlights grow.
            id: await sameId(readerId, notebook.asin || notebook.title, location, quote),
            quote,
            note,
            source: bookSource(notebook),
          })),
        ),
      ),
  });
  const kept = bring.data;
  return (
    <section className="cap-stack" data-gap="2" data-align="start">
      {kept ? (
        <p className="cap-text" data-size="small" data-face="ui" role="status">
          {kept.refused
            ? "Finish setting up your Foxing account, then press the button again."
            : kept.saved === 0
              ? "These highlights are already on Foxing."
              : `Saved ${count(kept.saved, "highlight")}.`}
        </p>
      ) : (
        <button
          type="button"
          className="cap-btn"
          data-variant="primary"
          disabled={bring.isPending}
          onClick={() => bring.mutate()}
        >
          {bring.isPending
            ? "Bringing them in..."
            : `Bring ${count(notebook.highlights.length, "highlight")} into Foxing`}
        </button>
      )}
      {kept && !kept.refused ? (
        <p className="cap-text" data-size="small" data-face="ui">
          <a className="link" href={`${FOXING}/commonplace`} target="_blank" rel="noopener">
            See them on Foxing
          </a>
        </p>
      ) : null}
      {notebook.more ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Amazon has not shown all of this book’s highlights yet. Scroll to the end of the list
          there, then press this button again for the rest.
        </p>
      ) : null}
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        They are kept private to you.
      </p>
      <FormError
        error={bring.isError ? "Foxing could not be reached. Try again in a moment." : null}
      />
    </section>
  );
}
