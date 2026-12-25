// The Books panel of Capsomer's site header, and the same links as groups for the phone's sheet.
import { ERA_BUCKETS } from "@foxing/core/catalog-buckets";
import type { HeaderGroup } from "capsomer/react/site-header";
import { Link } from "capsomer/react/link";
import { isOpen } from "~/lib/features";

const FIND_NEXT = { href: "/find-next-book", label: "Find your next book" };
const BROWSE = [
  { href: "/books", label: "All books" },
  { href: "/awards", label: "Award winners" },
  { href: "/picks", label: "Celebrity picks" },
  { href: "/book-of-the-month", label: "Book of the Month" },
];
const WRITERS = { href: "/writers", label: "Writers" };
/** No link offers the writers' pages until they open; an address typed still lights the Books section. */
export const WRITERS_LINKS = isOpen("writers") ? [WRITERS] : [];
/** The addresses that light the Books section. */
export const BOOKS_PATHS = [FIND_NEXT, ...BROWSE, WRITERS].map((l) => l.href);

const ERAS = ERA_BUCKETS.map((era) => ({ href: `/books?era=${era.slug}`, label: era.label }));

/** Finding your next book needs your shelf, so it shows signed in. Signed out, Writers has its own place in the header. */
const browse = (signedIn: boolean) =>
  signedIn ? [BROWSE[0], FIND_NEXT, ...BROWSE.slice(1), ...WRITERS_LINKS] : BROWSE;

export function booksGroups(signedIn: boolean): HeaderGroup[] {
  return [
    { label: "Browse", links: browse(signedIn) },
    { label: "By era", links: ERAS },
  ];
}

export function BooksPanel({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="fx-panel fx-panel-books">
      <div>
        <div className="cap-site-header-panel-label">Browse</div>
        <ul className="cap-site-header-panel-list">
          {browse(signedIn).map((item) => (
            <li key={item.href}>
              <Link to={item.href}>{item.label}</Link>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <div className="cap-site-header-panel-label">By era</div>
        <ul className="fx-panel-chips">
          {ERAS.map((era) => (
            <li key={era.href}>
              <Link to={era.href} className="fx-tag">
                {era.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
