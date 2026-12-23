// Where a club's members get its book, and the club's own shop and site. A club shows its own links once Foxing has verified it;
// until then only its leader sees them, in the form below.
import { useUpdateBookClub } from "@foxing/client/book-clubs";
import type { BookClubCard, BookClubPage, BookClubMemberPage } from "@foxing/types";
import { useState } from "react";
import { SubmitRow } from "../settings/settings-card";
import { HELLO_EMAIL } from "~/lib/origins";

/** One line a book: the club's shop first, then the shops and a library search. */
export function GetTheBook({ page }: { page: BookClubPage }) {
  const { shopUrl } = page.club;
  const alone = page.getTheBook.length === 1;
  return page.getTheBook.map((book) => (
    <p key={book.bookId} className="cap-text" data-size="small" data-face="ui">
      {alone ? "Get the book" : `Get ${book.title}`}:{" "}
      {shopUrl ? (
        <>
          <a href={shopUrl} rel="noopener nofollow ugc">
            The club's shop
          </a>
          {" · "}
        </>
      ) : null}
      {book.links.map((b, i) => (
        <span key={b.url}>
          {i > 0 ? " · " : ""}
          <a href={b.url} rel={b.sponsored ? "sponsored noopener" : "noopener"}>
            {b.label}
          </a>
        </span>
      ))}
    </p>
  ));
}

/** After the line of who runs the club: the mark, and the club's site. */
export function ClubMark({ club }: { club: BookClubCard }) {
  if (!club.isVerified) return null;
  return (
    <>
      {" · Verified by Foxing"}
      {club.websiteUrl ? (
        <>
          {" · "}
          <a href={club.websiteUrl} rel="noopener nofollow ugc">
            {new URL(club.websiteUrl).hostname.replace(/^www\./, "")}
          </a>
        </>
      ) : null}
    </>
  );
}

type Leading = NonNullable<BookClubMemberPage["leading"]>;

/** The leader's own: the club's shop and site, and the two files. */
export function ClubOwnLinks({
  club,
  leading,
  isLeader,
}: {
  club: BookClubCard;
  leading: Leading;
  isLeader: boolean;
}) {
  const update = useUpdateBookClub();
  const [saved, setSaved] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaved(false);
    const form = new FormData(e.currentTarget);
    const url = (name: string) => String(form.get(name) ?? "").trim() || null;
    const done = await update.run({
      clubId: club.id,
      shopUrl: url("shopUrl"),
      websiteUrl: url("websiteUrl"),
    });
    if (done) setSaved(true);
  }

  return (
    <>
      {isLeader ? (
        <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="4">
          <h3 className="cap-title" data-size="4">
            Your shop and site
          </h3>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {club.isVerified
              ? "Your shop's link comes first wherever the club's page says where to get the book."
              : `For a bookshop, a library or a charity. The club's page shows these once Foxing has checked who runs the club: write to ${HELLO_EMAIL}.`}
          </p>
          <div className="cap-field">
            <label htmlFor="shopUrl" className="block fx-club-new-field">
              Shop link
            </label>
            <input
              id="shopUrl"
              name="shopUrl"
              type="url"
              maxLength={300}
              defaultValue={leading.shopUrl ?? ""}
              className="cap-input py-2 fx-club-new-input"
            />
          </div>
          <div className="cap-field">
            <label htmlFor="websiteUrl" className="block fx-club-new-field">
              Website
            </label>
            <input
              id="websiteUrl"
              name="websiteUrl"
              type="url"
              maxLength={300}
              defaultValue={leading.websiteUrl ?? ""}
              className="cap-input py-2 fx-club-new-input"
            />
          </div>
          <SubmitRow
            disabled={update.pending}
            pending={update.pending}
            label="Save the links"
            pendingLabel="Saving..."
            done={saved ? "Saved." : null}
            error={update.error}
          />
        </form>
      ) : null}
      <div className="cap-stack" data-gap="3">
        <h3 className="cap-title" data-size="4">
          Files
        </h3>
        <p className="cap-text" data-size="small" data-face="ui">
          <a href={`/api/v1/clubs/${club.id}/members.csv`} download>
            Members, with the day each joined
          </a>
          {" · "}
          <a href={`/api/v1/clubs/${club.id}/books.csv`} download>
            The club's book list
          </a>
        </p>
      </div>
    </>
  );
}
