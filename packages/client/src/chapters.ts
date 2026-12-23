// A book's chapter list, the reader's "Done with this chapter", and listings (a typed chapter list for a book Foxing holds no text for).
import type * as W from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

const book = (bookId: string) => `/books/${encodeURIComponent(bookId)}`;

/** Where the phone downloads a book as one EPUB, under the API's base address; it sends its sign-in and `If-None-Match`. */
export const bookFilePath = (bookId: string) => `${book(bookId)}/file`;

export function useBookChapters(bookId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.chapters(bookId),
    queryFn: () => api.get<W.BookChapters>(`${book(bookId)}/chapters`),
    enabled: !!bookId,
  });
}

/** The whole list in order: a row with an id is renamed or moved, one without is new, a missing one is deleted. */
export function useSetBookChapters() {
  const api = useApi();
  return useWrite<{ bookId: string } & W.SetBookChaptersInput, W.BookChapters>({
    write: ({ bookId, ...input }) => api.put(`${book(bookId)}/chapters`, input),
    invalidates: ({ bookId }) => [keys.chapters(bookId), keys.listings],
  });
}

/** Folds a chapter in use into the one beside it; its notes, talk and reading records move with it. */
export function useMergeChapter() {
  const api = useApi();
  return useWrite<{ bookId: string; chapterId: string } & W.MergeChapterInput, W.BookChapters>({
    write: ({ bookId, chapterId, ...input }) =>
      api.post(`${book(bookId)}/chapters/${encodeURIComponent(chapterId)}/merge`, input),
    invalidates: ({ bookId }) => [keys.chapters(bookId), keys.readerPages, keys.reads],
  });
}

/** "Done with this chapter", and with `includeEarlier` every chapter before it. */
export function useFinishChapter() {
  const api = useApi();
  return useWrite<
    { bookId: string; chapterId: string } & W.FinishChapterInput,
    { chapters: W.ReaderChapter[] }
  >({
    write: ({ bookId, chapterId, ...input }) =>
      api.put(`${book(bookId)}/chapters/${encodeURIComponent(chapterId)}/finished`, input),
    // Finishing a chapter opens its talk in every read of the book.
    invalidates: () => [keys.readerPages, keys.reads, keys.allAnnotations],
  });
}

/** Listings by title or author, for "Start a read". */
export function useListings(q: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.listings, q],
    queryFn: () => api.get<{ listings: W.ListingItem[] }>(`/listings?q=${encodeURIComponent(q)}`),
  });
}

export function useCreateListing() {
  const api = useApi();
  return useWrite<W.CreateListingInput, W.BookChapters & { book: W.BookRef }>({
    write: (input) => api.post("/listings", { ...input }),
    invalidates: () => [keys.listings],
  });
}

/** A copy of someone else's listing that the copier owns and may edit. */
export function useCopyListing() {
  const api = useApi();
  return useWrite<{ listingId: string }, W.BookChapters & { book: W.BookRef }>({
    write: ({ listingId }) => api.post(`/listings/${encodeURIComponent(listingId)}/copy`),
    invalidates: () => [keys.listings],
  });
}
