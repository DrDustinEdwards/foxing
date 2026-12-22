// The Books panel of Capsomer's site header, and the same links as groups for the phone's sheet.
import { ERA_BUCKETS } from "@foxing/core/catalog-buckets";
import type { HeaderGroup } from "capsomer/react/site-header";
import { Link } from "capsomer/react/link";

const BOOKS_BROWSE = [
  { href: "/books", label: "All books" },
  { href: "/awards", label: "Award winners" },
  { href: "/writers", label: "Writers" },
];

export const booksGroups: HeaderGroup[] = [
  { label: "Browse", links: BOOKS_BROWSE },
  {
    label: "By era",
    links: ERA_BUCKETS.map((era) => ({ href: `/books?era=${era.slug}`, label: era.label })),
  },
];

export function BooksPanel() {
  return (
    <div className="fx-panel fx-panel-books">
      <div>
        <div className="cap-site-header-panel-label">Browse</div>
        <ul className="cap-site-header-panel-list">
          {BOOKS_BROWSE.map((item) => (
            <li key={item.href}>
              <Link to={item.href}>{item.label}</Link>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <div className="cap-site-header-panel-label">By era</div>
        <ul className="fx-panel-chips">
          {ERA_BUCKETS.map((era) => (
            <li key={era.slug}>
              <Link to={`/books?era=${era.slug}`} className="fx-tag">
                {era.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
