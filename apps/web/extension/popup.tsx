// The toolbar button's window: the book on the page in front, what Foxing knows of it, and, for a reader signed in to foxing.app,
// their shelf and their clubs.
import {
  ApiError,
  createFoxingQueryClient,
  FoxingDataProvider,
  keys,
  path,
  useApi,
  useCreatePoll,
  useKeepOwnCopy,
  useMe,
} from "@foxing/client";
import { useMyBookClubs } from "@foxing/client/book-clubs";
import { pollFromWanted } from "@foxing/client/talk-forms";
import { type ClubShelf, SHELF_LABELS, type ShelfStatus } from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { FormError } from "~/components/ui";
import { askWorker, type Match, type PageBook, type ToPage } from "./messages";
import "./popup.css";
import { FOXING } from "./site";
import { TagsSwitch } from "./tags-switch";
import "./theme";
import { foxingApi } from "./worker-api";

/** The book on the page in front, read by the page script; the script is put into a page that does not have it yet. */
async function bookInFront(): Promise<PageBook | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return null;
  const ask = () => chrome.tabs.sendMessage<ToPage, PageBook | null>(tab.id!, { type: "read" });
  try {
    return await ask();
  } catch {
    // No script there yet. Chrome's own pages and its store take none, and the page then has no book to give.
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["page.js"] });
      return await ask();
    } catch {
      return null;
    }
  }
}

const SHELVES: ShelfStatus[] = ["want", "reading", "finished"];
const outside = { target: "_blank", rel: "noopener" };

function Popup() {
  const found = useQuery({
    queryKey: ["page-book"],
    queryFn: async () => {
      const book = await bookInFront();
      return { book, match: book ? await askWorker<Match>({ type: "match", book }) : null };
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
  return (
    <main className="popup cap-stack" data-gap="4">
      <div className="cap-spread" data-align="center">
        <span className="fx-wordmark">Foxing</span>
        <a className="link" href={chrome.runtime.getURL("reader.html")} {...outside}>
          My books
        </a>
      </div>
      {found.isPending ? (
        <p className="fx-small-dim" role="status">
          Reading the page...
        </p>
      ) : found.data?.book ? (
        <Book book={found.data.book} match={found.data.match} />
      ) : (
        <p className="cap-text" data-face="ui">
          This page does not say it is about a book. Open a book’s page in a store, then press this
          button.
        </p>
      )}
      <TagsSwitch />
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
      <Keep book={book} />
    </>
  );
}

/** Shelving the book, and sending it to a club, for a reader signed in to foxing.app in this browser. */
function Keep({ book }: { book: PageBook }) {
  const me = useMe();
  if (me.isPending) return null;
  if (!me.data)
    return me.error instanceof ApiError && me.error.status === 401 ? (
      <div className="cap-stack" data-gap="2" data-align="start">
        <p className="cap-text" data-face="ui">
          Sign in to Foxing to save this book to your shelf or send it to your book club.
        </p>
        <a className="cap-btn" href={`${FOXING}/login`} {...outside}>
          Sign in to Foxing
        </a>
      </div>
    ) : (
      <FormError error="Foxing could not be reached. Try again in a moment." />
    );
  return (
    <>
      <Shelve book={book} />
      <Club book={book} />
    </>
  );
}

/** The page's book as the row Foxing shelves. */
const row = ({ title, author, isbn13 }: PageBook) => ({
  title,
  author,
  ...(isbn13 ? { isbn13 } : {}),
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
  const [voting, setVoting] = useState(false);
  const [copied, setCopied] = useState(false);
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
      {voting ? (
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
                await navigator.clipboard.writeText(link);
                setCopied(true);
              })()
            }
          >
            {copied ? "Copied" : "Copy the club’s link"}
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
                if (await poll.run({ readId: clubId, ...pollFromWanted(want) })) setVoting(true);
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
