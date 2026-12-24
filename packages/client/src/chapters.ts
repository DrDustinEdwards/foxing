// A book's chapter list, the reader's "Done with this chapter", and listings (a typed chapter list for a book Foxing holds no text for).
import type * as W from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { path, qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

/** Where the phone downloads a book as one EPUB, under the API's base address; it sends its sign-in and `If-None-Match`. */
export const bookFilePath = (bookId: string) => path`/books/${bookId}/file`;

export function useBookChapters(bookId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.chapters(bookId),
    queryFn: () => api.get<W.BookChapters>(path`/books/${bookId}/chapters`),
    enabled: !!bookId,
  });
}

/** The whole list as it should be: a chapter moved or renamed, or the one named in `remove` left out. */
export function useSetBookChapters() {
  const api = useApi();
  return useWrite<{ bookId: string } & W.SetBookChaptersInput, W.BookChapters>({
    write: ({ bookId, ...input }) => api.put(path`/books/${bookId}/chapters`, input),
    invalidates: ({ bookId }) => [keys.chapters(bookId), keys.releases],
  });
}

/** "Done with this chapter", and with `includeEarlier` every chapter before it. */
export function useFinishChapter() {
  const api = useApi();
  return useWrite<
    { bookId: string; chapterId: string } & W.FinishChapterInput,
    { chapters: W.ReaderChapter[]; finished: string[] }
  >({
    write: ({ bookId, chapterId, ...input }) =>
      api.put(path`/books/${bookId}/chapters/${chapterId}/finished`, input),
    // Finishing a chapter opens its talk in every read of the book.
    invalidates: ({ bookId }) => [
      keys.readerPages,
      keys.chapters(bookId),
      keys.reads,
      keys.allAnnotations,
    ],
  });
}

/** Listings by title or author, for "Start a read". */
export function useListings(q: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.listings, q],
    queryFn: () => api.get<{ listings: W.ListingItem[] }>(`/listings${qs({ q })}`),
  });
}

export function useCreateListing() {
  const api = useApi();
  return useWrite<W.CreateListingInput, W.BookChapters & { book: W.BookRef }>({
    write: (input) => api.post("/listings", { ...input }),
    invalidates: () => [keys.listings],
  });
}
