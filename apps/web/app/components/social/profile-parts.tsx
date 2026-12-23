// The parts of a reader's public profile, each a section with its own list.
import { activityText, VISIBILITY_LABELS } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Rating } from "capsomer/react/rating";
import "capsomer/rating.css";
import type { ReactNode } from "react";
import { CoverPicture } from "~/components/cover-image";
import { SafetyActions } from "~/components/social/safety-actions";
import { EmptyState } from "~/components/ui";
import { bookHref } from "~/lib/book-href";

type OpenProfile = Extract<W.ProfilePage, { isPrivate: false }>;

/** `own` is the link its owner gets beside the title. */
export function ProfileSection({
  title,
  own,
  children,
}: {
  title: string;
  own?: false | { to: string; label: string };
  children: ReactNode;
}) {
  return (
    <section className="cap-stack">
      <div className="cap-spread" data-gap="4" data-align="center">
        <h2 className="cap-title" data-size="3">
          {title}
        </h2>
        {own ? (
          <Link to={own.to} className="cap-text link" data-size="small" data-face="ui">
            {own.label}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** A row of covers, each with its title and, for one being read, how far along it is. */
export function ProfileCovers({ books }: { books: (W.ProfileBook & { progressPct?: number })[] }) {
  return (
    <ul className="fx-u-profile-row-3">
      {books.map((b) => (
        <li key={b.bookId} className="fx-u-profile-item">
          <Link to={bookHref(b.slug)} className="cap-stack" data-gap="3">
            {/* The title below names the book, so the cover is not read out. */}
            <span className="block fx-u-profile-label-2" aria-hidden>
              {b.coverUrl ? (
                <CoverPicture src={b.coverUrl} alt="" sizes="128px" className="fx-u-profile-img" />
              ) : (
                <span
                  className="cap-text justify-center fx-small-dim fx-u-profile-label-3"
                  data-align="center"
                >
                  {b.title}
                </span>
              )}
            </span>
            <span>
              <span className="cap-clamp block fx-ui-small fx-u-profile-label-4" data-lines="1">
                {b.title}
              </span>
              {b.progressPct === undefined ? null : (
                <span className="cap-clamp block fx-u-profile-label-5" data-lines="1">
                  {Math.round(b.progressPct)}% read
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function ProfileHighlights({ highlights }: { highlights: OpenProfile["publicHighlights"] }) {
  return (
    <ul className="cap-stack" data-gap="4">
      {highlights.map((h) => (
        <li key={h.id} className="cap-card">
          {h.selectedText ? (
            <blockquote className="fx-u-profile-quote">"{h.selectedText}"</blockquote>
          ) : null}
          {h.bookTitle ? (
            <p className="fx-mono-dim">
              {h.bookSlug ? (
                <Link to={`/books/${h.bookSlug}`} className="hover-accent">
                  {h.bookTitle}
                </Link>
              ) : (
                h.bookTitle
              )}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function ProfileShelves({ shelves }: { shelves: OpenProfile["publicShelves"] }) {
  return (
    <ul className="fx-card-grid fx-u-profile-grid">
      {shelves.map((s) => (
        <li key={s.id} className="py-3 cap-card fx-u-profile-card">
          <p
            className="cap-text"
            data-size="small"
            data-tone="ink"
            data-weight="strong"
            data-face="ui"
          >
            {s.name}
          </p>
          <p className="fx-mono-dim">{count(s.bookCount, "book")}</p>
        </li>
      ))}
    </ul>
  );
}

/** A review; one its writer marked for spoilers stays folded until the reader opens it. */
function Review({ text, hidden }: { text: string; hidden: boolean }) {
  const review = <p className="fx-u-profile-quote">{text}</p>;
  if (!hidden) return review;
  return (
    <details>
      <summary className="cap-text" data-size="small" data-face="ui">
        Contains spoilers
      </summary>
      {review}
    </details>
  );
}

export function ProfileDiary({
  entries,
  person,
}: {
  entries: OpenProfile["diary"];
  person: OpenProfile["profile"];
}) {
  return entries.length === 0 ? (
    <EmptyState title="No entries yet" />
  ) : (
    <ul className="cap-stack">
      {entries.map((d) => (
        <li key={d.id} className="cap-card">
          <div className="fx-baseline-between">
            <p className="cap-title" data-size="5">
              {d.book ? (
                <Link to={bookHref(d.book.slug)} className="hover-accent">
                  {d.book.title}
                </Link>
              ) : (
                "A book"
              )}
            </p>
            {d.ratingHalf == null ? null : <Rating value={d.ratingHalf / 2} size="sm" />}
          </div>
          {d.review ? <Review text={d.review} hidden={d.containsSpoilers} /> : null}
          {d.visibility !== "public" ? (
            <p className="fx-caps-wide">{VISIBILITY_LABELS[d.visibility]}</p>
          ) : null}
          {d.review ? (
            <SafetyActions person={person} targetType="book_review" targetId={d.id} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function ProfileLists({ lists }: { lists: OpenProfile["lists"] }) {
  return lists.length === 0 ? (
    <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
      No lists yet.
    </p>
  ) : (
    <ul className="cap-stack" data-gap="3">
      {lists.map((l) => (
        <li key={l.id}>
          <Link to={`/lists/${l.id}`} className="fx-between fx-profile-row">
            <span className="fx-ui-text">{l.title}</span>
            {!l.isPublic ? <span className="fx-u-profile-caps-2">Private</span> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function ProfileActivity({ activity }: { activity: OpenProfile["activity"] }) {
  return activity.length === 0 ? (
    <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
      Nothing recent.
    </p>
  ) : (
    <ul className="fx-ui-muted fx-u-profile-stack-3">
      {activity.map((a) => (
        <li key={a.id} className="fx-u-profile-item-2">
          {capitalized(activityText(a))}
        </li>
      ))}
    </ul>
  );
}
