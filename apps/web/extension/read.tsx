import { useQuery } from "@tanstack/react-query";
import { Link } from "capsomer/react/link";
import { useEffect, useMemo } from "react";
import { useParams } from "react-router";
import { ReaderView } from "~/components/reader/reader-view";
import { Container, EmptyState } from "~/components/ui";
import { openBookFiles } from "./book-files";
import { getBook, listNotes, updateBook } from "./books";

/** One book from the shelf, in Foxing's reader. */
export function Read() {
  const { id = "" } = useParams();
  // Read once per opening: the reader keeps the notes and the place itself from here.
  const opened = useQuery({
    queryKey: ["local-book", id],
    queryFn: async () => {
      const book = await getBook(id);
      return book ? { book, mine: await listNotes(id) } : null;
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  // Where the reader thinks the book's files are. Nothing answers there: `files` reads them from this computer instead.
  const root = `${location.origin}/book/${id}/`;
  const files = useMemo(() => openBookFiles(id, root), [id, root]);
  useEffect(() => files.close, [files]);
  const title = opened.data?.book.title;
  useEffect(() => {
    if (!title) return;
    document.title = `Reading ${title} | Foxing`;
    void updateBook(id, { openedAt: Date.now() });
    return () => {
      document.title = "Foxing";
    };
  }, [id, title]);

  if (opened.isPending) return null;
  if (!opened.data)
    return (
      <Container>
        <EmptyState title="This book is no longer on your shelf.">
          <Link to="/library" className="cap-btn">
            Back to your books
          </Link>
        </EmptyState>
      </Container>
    );
  const { book, mine } = opened.data;
  return (
    <ReaderView
      key={book.id}
      book={{ id: book.id, slug: `u_${book.id}`, title: book.title }}
      manifestUrl={`${root}manifest.json`}
      files={files.fetch}
      drawTitles={false}
      // The notes are kept on this computer, so there is nothing to sign in for.
      signedIn
      loginHref=""
      layers={{
        mine,
        leader: [],
        group: [],
        friends: [],
        talk: null,
        popular: [],
        nextCursor: null,
      }}
      read={null}
      initialLocator={book.locator}
      after={null}
      chapters={[]}
      coverUrl={null}
    />
  );
}
