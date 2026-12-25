// What the people who run a book club do on its page: pick the next book, let people in, change the club, close it.
import { useDeleteBookClub, useStartClubRead, useUpdateBookClub } from "@foxing/client/book-clubs";
import { clubChanges, clubDraft } from "@foxing/client/club-form";
import type { BookClubMemberPage } from "@foxing/types";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { Link } from "capsomer/react/link";
import { lazy, Suspense, useState } from "react";
import { useNavigate } from "react-router";
import type { SuggestedBook } from "../book-combobox";
import { JoinLink } from "../reads/join-link";
import { MONEY_OPEN } from "@foxing/client/not-open";
import { LeadEarnings } from "../reads/lead-earnings";
import { LeadPeople } from "../reads/lead-people";
import { LeadReports } from "../reads/lead-reports";
import { SubmitRow } from "../settings/settings-card";
import { FormError } from "../ui";
import { must } from "~/lib/read-form";
import { ClubFields, clubDraftFrom } from "./club-fields";
import { ClubOwnLinks } from "./club-links";

// The book search is the heaviest thing on the club's page and only its leaders use it, so it loads on demand.
const BookCombobox = lazy(() =>
  import("../book-combobox").then((m) => ({ default: m.BookCombobox })),
);

type LedClub = BookClubMemberPage & { leading: NonNullable<BookClubMemberPage["leading"]> };

/** "Pick our next book": the book becomes a read in the club, free and at each member's own speed, with a seat for every member. */
export function PickBook({ clubId, slug }: { clubId: string; slug: string }) {
  const start = useStartClubRead();
  const [book, setBook] = useState<SuggestedBook | null>(null);
  const navigate = useNavigate();

  async function begin() {
    if (!book) return;
    const made = await start.run({ clubId, bookId: book.id });
    if (!made) return;
    setBook(null);
    // A book whose chapters could not be set at once waits as a draft for its leader to finish.
    if (!made.read.publishedAt) void navigate(`/reads/${made.read.slug ?? made.read.id}/lead`);
  }

  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <Suspense fallback={null}>
        <BookCombobox
          label="Pick our next book"
          help="Every member gets a seat, and everyone reads at their own speed."
          onPick={setBook}
        />
      </Suspense>
      {book ? (
        <button
          type="button"
          className="cap-btn"
          data-variant="primary"
          disabled={start.pending}
          onClick={() => void begin()}
        >
          {start.pending ? "Starting..." : `Start reading ${book.title}`}
        </button>
      ) : null}
      <FormError error={start.error} />
      <Link to={`/reads/new?club=${slug}`} className="fx-ui-accent">
        Or set dates or a price
      </Link>
    </div>
  );
}

function Details({ page }: { page: LedClub }) {
  const { club } = page;
  const update = useUpdateBookClub();
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaved(false);
    const input = clubChanges(
      clubDraftFrom(new FormData(e.currentTarget)),
      clubDraft(club, page.leading),
    );
    setProblem(typeof input === "string" ? input : null);
    if (typeof input === "string") return;
    // Nothing changed is already saved.
    if (Object.keys(input).length === 0 || (await update.run({ clubId: club.id, ...input })))
      setSaved(true);
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="5">
      <ClubFields club={club} leading={page.leading} />
      <SubmitRow
        pending={update.pending}
        label="Save"
        pendingLabel="Saving..."
        done={saved ? "Saved." : null}
        error={problem ?? update.error}
      />
    </form>
  );
}

export function ClubLead({ page, viewerId }: { page: LedClub; viewerId: string }) {
  const { club, leading } = page;
  const isLeader = page.seat.role === "owner";
  const close = useDeleteBookClub();
  const asking = useConfirmAction<true>();
  const navigate = useNavigate();

  return (
    <section className="cap-stack" data-gap="7">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <h2 className="cap-title" data-size="3">
        Run the club
      </h2>

      {leading.drafts.length > 0 ? (
        <div className="cap-stack" data-gap="3">
          <h3 className="cap-title" data-size="4">
            Not started yet
          </h3>
          <ul className="cap-stack" data-gap="2">
            {leading.drafts.map((r) => (
              <li key={r.id} className="cap-text" data-size="small" data-face="ui">
                <Link to={`/reads/${r.slug ?? r.id}/lead`}>{r.title}</Link>
                <span data-tone="dim"> · members see it once it is published</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="cap-stack" data-gap="4">
        <h3 className="cap-title" data-size="4">
          Members
        </h3>
        <LeadPeople
          club
          page={{ read: { id: club.id }, leading }}
          isLeader={isLeader}
          viewerId={viewerId}
        />
      </div>

      <div className="cap-stack" data-gap="4">
        <h3 className="cap-title" data-size="4">
          Reports
        </h3>
        <LeadReports club readId={club.id} />
      </div>

      {MONEY_OPEN && isLeader ? (
        <div className="cap-stack" data-gap="4">
          <h3 className="cap-title" data-size="4">
            Earnings
          </h3>
          <LeadEarnings readId={club.id} />
        </div>
      ) : null}

      {leading.joinCode ? (
        <JoinLink
          level={3}
          readId={club.id}
          name={club.name}
          code={leading.joinCode}
          isLeader={isLeader}
        />
      ) : null}

      <ClubOwnLinks club={club} leading={leading} isLeader={isLeader} />

      {isLeader ? (
        <>
          <div className="cap-stack" data-gap="4">
            <h3 className="cap-title" data-size="4">
              About the club
            </h3>
            <Details page={page} />
          </div>
          <div className="cap-stack" data-gap="3" data-align="start">
            <h3 className="cap-title" data-size="4">
              Close the club
            </h3>
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              A club closes between books. What it read stays with the people who read it.
            </p>
            <button
              type="button"
              className="cap-btn"
              data-variant="danger"
              disabled={close.pending}
              onClick={(e) => asking.ask(true, e.currentTarget)}
            >
              Close this club
            </button>
            <FormError error={close.error} />
          </div>
          <ConfirmDialog
            open={asking.subject !== null}
            title={`Close ${club.name}?`}
            body={[
              "Nobody can find or open it once it is closed.",
              "For 30 days you can bring it back from the Book clubs page, as it was. After that its members, discussions, polls, and meetings are gone for good.",
              ...(club.price
                ? [
                    "Paid dues stop, and unused time is refunded. If you bring the club back, members who paid have to join and pay again.",
                  ]
                : []),
            ]}
            action="Close the club"
            cancelLabel="Keep it"
            perform={async () => {
              must(await close.run({ clubId: club.id }));
              void navigate("/clubs");
            }}
            {...asking.props}
          />
        </>
      ) : null}
    </section>
  );
}
