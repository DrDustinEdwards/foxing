import { friendsLine } from "@foxing/client/talk-words";
import { GENRES } from "@foxing/types";
import type { ForYou } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Filters } from "~/components/ui";
import "~/styles/club-find.css";
import "~/styles/clubs.css";

interface Found {
  q?: string;
  genre?: string;
  /** Reads of one book. */
  book?: string;
}

/** The words and the genre in a list page's address; a genre that is not one of ours is dropped. */
export function foundFrom(url: URL): Found {
  const genre = url.searchParams.get("genre");
  return {
    q: url.searchParams.get("q")?.trim().slice(0, 120) || undefined,
    genre: GENRES.some((g) => g.slug === genre) ? (genre ?? undefined) : undefined,
    book: url.searchParams.get("book")?.slice(0, 200) || undefined,
  };
}

export const address = (path: string, found: Found & { cursor?: string }) => {
  const search = new URLSearchParams(
    Object.entries(found).filter((e): e is [string, string] => !!e[1]),
  ).toString();
  return search ? `${path}?${search}` : path;
};

/** A search box and the genres over a list of clubs or reads. A plain form and links: the page's loader does the finding. */
export function Finder({ path, label, found }: { path: string; label: string; found: Found }) {
  return (
    <div className="cap-stack" data-gap="4">
      <form method="get" action={path} role="search" className="fx-find-row">
        <input
          type="search"
          name="q"
          defaultValue={found.q ?? ""}
          aria-label={label}
          placeholder={label}
          maxLength={120}
          className="cap-input py-2"
        />
        {found.genre ? <input type="hidden" name="genre" value={found.genre} /> : null}
        {found.book ? <input type="hidden" name="book" value={found.book} /> : null}
        <button type="submit" className="cap-btn">
          Search
        </button>
      </form>
      <Filters label="Genre" on={[GENRES.find((g) => g.slug === found.genre)?.label]}>
        <nav aria-label="Genres" className="cap-cluster" data-gap="2">
          <Link
            to={address(path, { ...found, genre: undefined })}
            className="cap-chip"
            aria-current={found.genre ? undefined : "true"}
          >
            All
          </Link>
          {GENRES.map((g) => (
            <Link
              key={g.slug}
              to={address(path, { ...found, genre: g.slug })}
              className="cap-chip"
              aria-current={found.genre === g.slug ? "true" : undefined}
            >
              {g.label}
            </Link>
          ))}
        </nav>
      </Filters>
    </div>
  );
}

/** The two "for you" lists; each shows only when it has something in it. */
export function ForYouLists<Card extends { id: string }>({
  forYou,
  what,
  row,
}: {
  forYou: ForYou<Card>;
  /** "Clubs" or "Reads". */
  what: string;
  row: (card: Card) => React.ReactNode;
}) {
  return (
    <>
      {forYou.shelf.length > 0 ? (
        <section className="cap-stack" data-gap="5">
          <h2 className="fx-head" data-size="block">
            {what} reading a book on your shelf
          </h2>
          <div className="fx-clubs-grid">
            {forYou.shelf.map((card) => (
              <div key={card.id}>{row(card)}</div>
            ))}
          </div>
        </section>
      ) : null}
      {forYou.friends.length > 0 ? (
        <section className="cap-stack" data-gap="5">
          <h2 className="fx-head" data-size="block">
            {what} with people you follow
          </h2>
          <div className="fx-clubs-grid">
            {forYou.friends.map((card) => (
              <div key={card.id} className="cap-stack" data-gap="2">
                {row(card)}
                <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                  {friendsLine(card)}
                </p>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
