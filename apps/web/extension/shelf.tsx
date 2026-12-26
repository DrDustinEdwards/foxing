import { UPLOAD_ACCEPT } from "@foxing/client/uploads";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, routerRenderLink } from "capsomer/react/link";
import { SiteHeader } from "capsomer/react/site-header";
import { useEffect, useState } from "react";
import { FileButton } from "~/components/file-button";
import { RemoveButton } from "~/components/remove-button";
import { Container, EmptyState, FormError } from "~/components/ui";
import { FOXING } from "./site";
import { TagsSwitch } from "./tags-switch";
import { addBook, bookFile, listBooks, type LocalBook, onShelfChange, removeBook } from "./books";

const SHELF = ["local-shelf"];

/** The books kept on this computer. */
export function Shelf() {
  const shelf = useQuery({ queryKey: SHELF, queryFn: listBooks });
  const cache = useQueryClient();
  useEffect(() => onShelfChange(() => void cache.invalidateQueries({ queryKey: SHELF })), [cache]);
  const [left, setLeft] = useState(0);
  const [problems, setProblems] = useState<string[]>([]);

  // One at a time: a book is unpacked in this page's memory.
  const add = async (files: File[]) => {
    setProblems([]);
    setLeft(files.length);
    for (const file of files) {
      try {
        await addBook(file);
      } catch (error) {
        const why = error instanceof Error ? error.message : "It could not be opened.";
        setProblems((list) => [...list, `${file.name}: ${why}`]);
      }
      setLeft((n) => n - 1);
    }
  };

  return (
    <>
      <SiteHeader
        logo={{
          href: "/library",
          label: "Foxing",
          wordmark: (
            <span className="fx-wordmark" aria-hidden="true">
              Foxing
            </span>
          ),
        }}
        sections={[]}
        extras={[{ id: "site", label: "foxing.app", href: FOXING }]}
        skipTo="#main"
        renderLink={routerRenderLink}
      />
      <Container>
        <main id="main" className="cap-stack fx-block" data-gap="6">
          <h1 className="fx-head" data-size="page">
            Your books
          </h1>
          <div className="cap-stack" data-gap="2" data-align="start">
            <FileButton
              accept={UPLOAD_ACCEPT}
              pending={left > 0}
              onFiles={(files) => void add(files)}
            >
              {left > 1 ? `Opening, ${left} to go...` : left === 1 ? "Opening..." : "Add a book"}
            </FileButton>
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              A DRM-free EPUB or Kindle file (MOBI or AZW3). It stays on this computer.{" "}
              <span className="fx-drop-hint">
                You can add several at once, or drop them on this page.
              </span>
            </p>
            {problems.map((problem) => (
              <FormError key={problem} error={problem} />
            ))}
          </div>
          <TagsSwitch />
          {!shelf.data ? (
            <p className="fx-small-dim" role="status">
              {shelf.isError ? "Your books did not load. Reload the page." : "Loading..."}
            </p>
          ) : shelf.data.length === 0 ? (
            <EmptyState title="No books here yet." />
          ) : (
            <div className="fx-grid-2 fx-library-grid-2">
              {shelf.data.map((book) => (
                <Tile
                  key={book.id}
                  book={book}
                  remove={async () => {
                    await removeBook(book.id);
                    await cache.invalidateQueries({ queryKey: SHELF });
                    return true;
                  }}
                />
              ))}
            </div>
          )}
        </main>
      </Container>
    </>
  );
}

/** The cover, from the book's own files, as an address this page can show. */
function useCover({ id, cover }: LocalBook): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!cover) return;
    let made: string | undefined;
    let gone = false;
    void bookFile(id, cover).then((file) => {
      if (!file || gone) return;
      made = URL.createObjectURL(file);
      setUrl(made);
    });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, cover]);
  return url;
}

function Tile({ book, remove }: { book: LocalBook; remove: () => Promise<boolean> }) {
  const to = `/read/${book.id}`;
  const read = Math.min(100, Math.round(book.progressPct));
  const cover = useCover(book);
  return (
    <div className="cap-card cap-stack fx-library-card-2" data-gap="5">
      {/* The title below is the link by name; the cover is the same door for a pointer. */}
      <Link to={to} className="relative block" aria-hidden="true" tabIndex={-1}>
        <div className="cover-img">
          {cover ? (
            <img className="cover-img-photo" src={cover} alt="" />
          ) : (
            <div className="cover-img-fallback">
              <span>{book.title}</span>
            </div>
          )}
        </div>
      </Link>
      {read > 0 ? (
        <div className="cap-stack fx-library-box" data-gap="2">
          <progress
            className="fx-progress"
            aria-label={`${book.title}: reading progress`}
            value={read}
            max={100}
          />
          <span className="fx-small-dim">{read}% read</span>
        </div>
      ) : null}
      <div className="cap-stack fx-library-box" data-gap="2">
        <Link to={to} className="fx-item-title">
          {book.title}
        </Link>
        {book.author ? (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {book.author}
          </p>
        ) : null}
      </div>
      <div className="fx-library-box">
        <RemoveButton
          title={`Remove ${book.title}?`}
          body="The book, your place in it, and your notes on it are deleted from this computer."
          className="cap-btn"
          data-variant="quiet"
          remove={remove}
        >
          Remove
        </RemoveButton>
      </div>
    </div>
  );
}
