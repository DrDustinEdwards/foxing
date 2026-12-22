// What the club is reading and who is in it. A moderator changes the book and lets in readers who asked to join.
import { useApproveMember, useUpdateClub } from "@foxing/client";
import type { BookRef, ClubMemberItem } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { BookCombobox } from "../book-combobox";
import { ErrorText } from "./club-sections";

export function ClubBookSection({
  clubId,
  book,
  canModerate,
}: {
  clubId: string;
  book: BookRef | null;
  canModerate: boolean;
}) {
  const update = useUpdateClub();
  return (
    <section className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="3">
        Reading now
      </h2>
      {book ? (
        <p className="cap-text">
          {/* A release or an upload has no book page: its text opens in the reader, for those the read lets in. */}
          <Link to={`/${book.slug.includes("_") ? "read" : "books"}/${book.slug}`}>
            {book.title}
          </Link>
          <span data-tone="dim"> by {book.author}</span>
        </p>
      ) : (
        <p className="cap-text" data-tone="dim">
          No book picked yet.
        </p>
      )}
      {canModerate ? (
        <>
          <BookCombobox
            label={book ? "Change the book" : "Pick a book"}
            disabled={update.pending}
            onPick={(b) => update.fire({ clubId, currentBookId: b.id })}
          />
          <ErrorText error={update.error} />
        </>
      ) : null}
    </section>
  );
}

const nameOf = (m: ClubMemberItem) => m.profile?.displayName ?? m.profile?.username ?? "A reader";

export function MembersSection({
  clubId,
  members,
  canModerate,
}: {
  clubId: string;
  members: ClubMemberItem[];
  canModerate: boolean;
}) {
  const approve = useApproveMember();
  const requests = canModerate ? members.filter((m) => m.status === "requested") : [];
  const active = members.filter((m) => m.status === "active");
  return (
    <section className="cap-stack" data-gap="3">
      {requests.length > 0 ? (
        <div className="cap-stack" data-gap="2">
          <h2 className="cap-title" data-size="3">
            Asking to join
          </h2>
          {requests.map((m) => (
            <div key={m.userId} className="cap-spread" data-gap="3" data-align="center">
              <span className="cap-text">{nameOf(m)}</span>
              <button
                type="button"
                className="cap-btn"
                disabled={approve.pending}
                onClick={() => approve.fire({ clubId, userId: m.userId })}
              >
                Approve
              </button>
            </div>
          ))}
          <ErrorText error={approve.error} />
        </div>
      ) : null}
      <h2 className="cap-title" data-size="3">
        Members
      </h2>
      <ul className="cap-stack" data-gap="1">
        {active.map((m) => (
          <li key={m.userId} className="cap-text">
            {nameOf(m)}
            {m.role === "member" ? "" : ` · ${m.role}`}
          </li>
        ))}
      </ul>
    </section>
  );
}
