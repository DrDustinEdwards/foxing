import { useDeleteAnnotation } from "@foxing/client";
import { type ReactNode, useState } from "react";
import { useRevalidator } from "react-router";
import { NativeSelect } from "capsomer/react/select-native";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { RemoveButton } from "~/components/remove-button";
import { Container, EmptyState, FormError, PageHeader, Status } from "~/components/ui";
import { bookHref } from "~/lib/book-href";

/** One of the reader's own notes with its book (a MyNotesPage note). */
type BookFields = {
  id: string;
  quote: string | null;
  body: string | null;
  sourceTitle: string | null;
  book: { id: string; slug: string; title: string; author: string } | null;
};

/** Prefixed, so no title can read as another book's slug or as the filter's "all". */
function bookKey(e: BookFields): string {
  return e.book ? `book:${e.book.slug}` : `title:${e.sourceTitle ?? ""}`;
}
function bookLabelOf(e: BookFields): string {
  return e.book?.title ?? e.sourceTitle ?? "Unknown book";
}

function bookOptions(entries: BookFields[]): Array<{ key: string; label: string }> {
  const books: Array<{ key: string; label: string }> = [];
  const seenBooks = new Set<string>();
  for (const e of entries) {
    const k = bookKey(e);
    if (!seenBooks.has(k)) {
      seenBooks.add(k);
      books.push({ key: k, label: bookLabelOf(e) });
    }
  }
  return books;
}

function AnnotationFilters({
  query,
  onQuery,
  placeholder,
  label,
  books,
  book,
  onBook,
  shown,
  total,
  children,
}: {
  query: string;
  onQuery: (q: string) => void;
  placeholder: string;
  label: string;
  books: Array<{ key: string; label: string }>;
  book: string;
  onBook: (b: string) => void;
  shown: number;
  total: number;
  children?: ReactNode;
}) {
  return (
    <div className="cap-stack" data-gap="4">
      <div className="cap-cluster" data-gap="4">
        <input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          className="cap-input fx-highlights-input"
        />
        {books.length > 1 ? (
          <label className="cap-text" data-size="small" data-tone="muted" data-face="ui">
            <span className="cap-sr-only">Filter by book</span>
            <NativeSelect
              value={book}
              onChange={(e) => onBook(e.target.value)}
              options={[
                { value: "all", label: "All books" },
                ...books.map((b) => ({ value: b.key, label: b.label })),
              ]}
            />
          </label>
        ) : null}
      </div>
      {children}
      <Status data-size="tiny">
        {shown} of {total}
      </Status>
    </div>
  );
}

function NoteCard({ note, children }: { note: BookFields; children: ReactNode }) {
  const remove = useDeleteAnnotation();
  const { revalidate } = useRevalidator();
  return (
    <li className="cap-card cap-stack" data-gap="5">
      {children}
      <div className="cap-cluster">
        <RemoveButton
          title="Remove this note?"
          className="fx-text-btn"
          disabled={remove.pending}
          remove={async () => {
            const done = await remove.run({ bookId: note.book?.id ?? null, id: note.id });
            if (done) await revalidate();
            return done;
          }}
        />
      </div>
      <FormError error={remove.error} />
    </li>
  );
}

function BookGroups<T extends BookFields>({
  items,
  empty,
  renderItem,
}: {
  items: T[];
  empty: string;
  renderItem: (item: T) => ReactNode;
}) {
  const groups: Array<{
    key: string;
    label: string;
    author: string | null;
    slug: string | null;
    items: T[];
  }> = [];
  const groupIndex = new Map<string, number>();
  for (const e of items) {
    const k = bookKey(e);
    let i = groupIndex.get(k);
    if (i === undefined) {
      i = groups.length;
      groupIndex.set(k, i);
      groups.push({
        key: k,
        label: bookLabelOf(e),
        author: e.book?.author ?? null,
        slug: e.book?.slug ?? null,
        items: [],
      });
    }
    groups[i].items.push(e);
  }

  if (groups.length === 0)
    return (
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {empty}
      </p>
    );
  return (
    <div className="cap-stack" data-gap="7">
      {groups.map((g) => (
        <section key={g.key} className="cap-stack" data-gap="4">
          <h2 className="cap-title" data-size="5">
            {g.slug ? (
              <Link to={bookHref(g.slug)} className="hover-accent">
                {g.label}
              </Link>
            ) : (
              g.label
            )}
            {g.author ? (
              <span className="cap-text" data-tone="dim">
                {" "}
                by {g.author}
              </span>
            ) : null}
          </h2>
          <ul className="cap-stack" data-gap="4">
            {g.items.map((e) => (
              <NoteCard key={e.id} note={e}>
                {renderItem(e)}
              </NoteCard>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The page of one kind of the reader's notes: searched, filtered, and grouped by book in the browser. */
export function NotesPage<T extends BookFields>({
  title,
  none,
  search,
  notes,
  only = () => true,
  renderItem,
  children,
}: {
  title: string;
  /** Said when there are none at all. */
  none: string;
  search: string;
  notes: T[];
  /** The page's own filter, drawn as `children`. */
  only?: (note: T) => boolean;
  renderItem: (note: T) => ReactNode;
  children?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [book, setBook] = useState("all");
  const q = query.trim().toLowerCase();
  const shown = notes.filter(
    (n) =>
      only(n) &&
      (book === "all" || bookKey(n) === book) &&
      [n.quote, n.body, n.sourceTitle, n.book?.title, n.book?.author]
        .join(" ")
        .toLowerCase()
        .includes(q),
  );
  return (
    <PageShell>
      <Container>
        <PageHeader title={title} />
        {notes.length === 0 ? (
          <EmptyState title={none} />
        ) : (
          <div className="cap-stack" data-gap="6">
            <AnnotationFilters
              query={query}
              onQuery={setQuery}
              placeholder={search}
              label={search}
              books={bookOptions(notes)}
              book={book}
              onBook={setBook}
              shown={shown.length}
              total={notes.length}
            >
              {children}
            </AnnotationFilters>
            <BookGroups
              items={shown}
              empty="Nothing matches those filters."
              renderItem={renderItem}
            />
          </div>
        )}
      </Container>
    </PageShell>
  );
}
