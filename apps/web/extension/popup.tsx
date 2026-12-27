// The toolbar button's window: the book on the page in front, what Foxing knows of it, and, for a reader signed in to foxing.app,
// their shelf and their clubs.
import {
  createFoxingQueryClient,
  FoxingDataProvider,
  keys,
  path,
  useApi,
  useCreatePoll,
  useKeepOwnCopy,
} from "@foxing/client";
import { useMyBookClubs } from "@foxing/client/book-clubs";
import { pollFromWanted } from "@foxing/client/talk-forms";
import { type ClubShelf, SHELF_LABELS, type ShelfStatus } from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { FormError } from "~/components/ui";
import { askPage, askWorker, type Match, type PageAnswer, type PageBook } from "./messages";
import { Highlights } from "./popup-kindle";
import { Today } from "./popup-today";
import { SignedIn } from "./signed-in";
import "./popup.css";
import { FOXING } from "./site";
import tail from "./tail.svg";
import { TagsSwitch } from "./tags-switch";
import "./theme";
import wordmark from "./wordmark.svg";
import { foxingApi } from "./worker-api";

/** What the page in front says of itself. */
async function pageInFront(): Promise<PageAnswer | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id === undefined ? null : askPage<PageAnswer>(tab.id, { type: "read" });
}

const SHELVES: ShelfStatus[] = ["want", "reading", "finished"];
const outside = { target: "_blank", rel: "noopener" };

function Popup() {
  const found = useQuery({
    queryKey: ["page-book"],
    queryFn: async () => {
      const page = await pageInFront();
      const book = page?.book ?? null;
      return {
        book,
        notebook: page?.notebook ?? null,
        match: book ? await askWorker<Match>({ type: "match", book }) : null,
      };
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
  return (
    <main className="popup cap-stack" data-gap="4">
      <div className="cap-spread" data-align="center">
        <img src={wordmark} alt="Foxing" width={124} height={44} />
        <a className="link" href={chrome.runtime.getURL("reader.html")} {...outside}>
          My books
        </a>
      </div>
      {found.isPending ? (
        <p className="fx-small-dim" role="status">
          Reading the page...
        </p>
      ) : found.data?.notebook ? (
        <Highlights notebook={found.data.notebook} />
      ) : found.data?.book ? (
        <Book book={found.data.book} match={found.data.match} />
      ) : (
        <Today />
      )}
      <TagsSwitch />
      <img className="popup-tail" src={tail} alt="" width={352} height={171} />
    </main>
  );
}

function Book({ book, match }: { book: PageBook; match: Match }) {
  return (
    <>
      <div className="cap-stack" data-gap="1">
        <h1 className="fx-item-title">{match?.title ?? book.title}</h1>
        {book.author ? (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {match?.author ?? book.author}
          </p>
        ) : null}
      </div>
      {match ? (
        <div className="cap-stack" data-gap="2" data-align="start">
          {match.marks.map((mark) => (
            <p key={mark} className="cap-text" data-size="small" data-face="ui">
              {mark}
            </p>
          ))}
          <a
            className="cap-btn"
            data-variant="primary"
            href={`${FOXING}/books/${match.slug}`}
            {...outside}
          >
            {match.free ? "Read it free on Foxing" : "See it on Foxing"}
          </a>
        </div>
      ) : null}
      <Keep book={book} matched={!!match} />
    </>
  );
}

/** Shelving the book, and sending it to a club, for a reader signed in to foxing.app in this browser. */
function Keep({ book, matched }: { book: PageBook; matched: boolean }) {
  return (
    <SignedIn
      ask="Sign in to Foxing to save this book to your shelf or send it to your book club."
      beside={matched}
    >
      {() => (
        <>
          <Shelve book={book} />
          <Club book={book} />
        </>
      )}
    </SignedIn>
  );
}

/** The page's book as the row Foxing shelves. */
const row = ({ title, author, isbn13 }: PageBook) => ({
  title,
  author,
  ...(isbn13 ? { isbn: isbn13 } : {}),
});

function Shelve({ book }: { book: PageBook }) {
  const keep = useKeepOwnCopy();
  const [saved, setSaved] = useState<ShelfStatus | null>(null);
  return (
    <section className="cap-stack" data-gap="2">
      <h2 className="fx-small-dim">Save to my shelf</h2>
      <div className="cap-cluster" data-gap="2">
        {SHELVES.map((status) => (
          <button
            key={status}
            type="button"
            className="cap-btn"
            data-size="sm"
            data-variant={saved === status ? "primary" : undefined}
            aria-pressed={saved === status}
            disabled={keep.pending}
            onClick={() =>
              void (async () => {
                if (await keep.run({ ...row(book), status })) setSaved(status);
              })()
            }
          >
            {SHELF_LABELS[status]}
          </button>
        ))}
      </div>
      <p className="cap-text" data-size="small" data-face="ui" role="status">
        {saved ? `Saved to ${SHELF_LABELS[saved]}.` : ""}
      </p>
      <FormError error={keep.error} />
    </section>
  );
}

function Club({ book }: { book: PageBook }) {
  const clubs = useMyBookClubs().data?.mine ?? [];
  const [picked, setPicked] = useState("");
  const clubId = picked || clubs[0]?.id || "";
  const club = clubs.find((c) => c.id === clubId);
  const api = useApi();
  const keep = useKeepOwnCopy();
  const poll = useCreatePoll();
  /** The club the book went to, and whether its list took it. */
  const [sent, setSent] = useState<{ clubId: string; listed: boolean } | null>(null);
  /** The club whose vote was started here, and whether its link was copied. */
  const [voted, setVoted] = useState<{ clubId: string; copied: boolean } | null>(null);
  const here = sent?.clubId === clubId ? sent : null;
  // Asked for once the book is on the list: how many books the vote would be between.
  const shelf = useQuery({
    queryKey: keys.clubShelf(clubId),
    queryFn: () => api.get<ClubShelf>(path`/clubs/${clubId}/shelf`),
    enabled: !!here,
  });
  if (!club) return null;
  // The club's own page offers the vote to the same members: its leaders, and the rest where the club lets them.
  const mayPoll = club.seat.role !== "member" || club.memberCan.includes("poll");
  const want = shelf.data?.want ?? [];
  const link = `${FOXING}/clubs/${club.slug}`;
  return (
    <section className="cap-stack" data-gap="2">
      <h2 className="fx-small-dim">Send to my book club</h2>
      {clubs.length > 1 ? (
        <select
          className="cap-select"
          aria-label="Book club"
          value={clubId}
          onChange={(e) => setPicked(e.target.value)}
        >
          {clubs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      ) : null}
      {here ? (
        <p className="cap-text" data-size="small" data-face="ui" role="status">
          {here.listed
            ? `On the list of books ${club.name} wants to read.`
            : `${club.name} already has it on its list, or the list is full.`}
        </p>
      ) : (
        <div>
          <button
            type="button"
            className="cap-btn"
            data-size="sm"
            disabled={keep.pending}
            onClick={() =>
              void (async () => {
                const result = await keep.run({ ...row(book), status: "want", clubId });
                if (result) setSent({ clubId, listed: result.club > 0 });
              })()
            }
          >
            Add to {clubs.length > 1 ? "its" : `${club.name}’s`} list
          </button>
        </div>
      )}
      {voted?.clubId === clubId ? (
        <div className="cap-cluster" data-gap="2" data-align="center">
          <p className="cap-text" data-size="small" data-face="ui" role="status">
            The vote is open.
          </p>
          <button
            type="button"
            className="cap-btn"
            data-size="sm"
            onClick={() =>
              void (async () => {
                // Chrome refuses the clipboard to a window that has lost the front; the button then stays as it was.
                try {
                  await navigator.clipboard.writeText(link);
                  setVoted({ clubId, copied: true });
                } catch {
                  return;
                }
              })()
            }
          >
            {voted.copied ? "Copied" : "Copy the club’s link"}
          </button>
        </div>
      ) : here && mayPoll && want.length >= 2 ? (
        <div>
          <button
            type="button"
            className="cap-btn"
            data-size="sm"
            disabled={poll.pending}
            onClick={() =>
              void (async () => {
                if (await poll.run({ readId: clubId, ...pollFromWanted(want) }))
                  setVoted({ clubId, copied: false });
              })()
            }
          >
            {poll.pending
              ? "Starting the vote..."
              : `Start a vote between the ${want.length} books`}
          </button>
        </div>
      ) : null}
      <FormError error={keep.error ?? poll.error} />
    </section>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FoxingDataProvider api={foxingApi} queryClient={createFoxingQueryClient()}>
      <Popup />
    </FoxingDataProvider>
  </StrictMode>,
);
