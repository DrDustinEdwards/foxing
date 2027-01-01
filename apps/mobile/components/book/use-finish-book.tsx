// Finishing a book, from its page or its last chapter: the shelf, how it was, then the card to share, which offers the next of its series.
import { useBookNotes, useMyBook, useSetBookStatus } from "@foxing/client";
import type { BookRef } from "@foxing/types";
import { type Href, useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { DiarySheet } from "@/components/diary/diary-sheet";
import { haptic } from "@/lib/haptics";

/** `leave` puts the card in this screen's place. Put `sheet` on the screen. */
export function useFinishBook(
  book: BookRef | null | undefined,
  { next, leave }: { next?: BookRef | null; leave?: boolean },
) {
  const router = useRouter();
  const startedAt = useMyBook(book?.id ?? "", undefined, !!book).data?.startedAt;
  const notes = useBookNotes(book?.id ?? "", null).data?.mine ?? [];
  const setStatus = useSetBookStatus();
  // The card opens once the sheet is gone, so two routes never stack.
  const [asking, setAsking] = useState(false);

  const showCard = (book: BookRef, ratingHalf: number | null) => {
    const card: Href = {
      pathname: "/quote-card",
      params: {
        type: "finished",
        bookId: book.id,
        bookSlug: book.slug,
        bookTitle: book.title,
        author: book.author,
        coverUrl: book.coverUrl ?? "",
        daysToRead: startedAt
          ? String(Math.max(1, Math.round((Date.now() - startedAt) / 86_400_000)))
          : "",
        highlightCount: String(notes.filter((n) => n.type === "highlight").length),
        ratingHalf: String(ratingHalf ?? ""),
        // The card's own screen offers the next of the series.
        ...(next ? { nextSlug: next.slug, nextTitle: next.title } : {}),
      },
    };
    if (leave) router.replace(card);
    else router.push(card);
  };

  return {
    async finish() {
      if (!book) return;
      // Nothing is celebrated that the phone or the server could not keep.
      if (!(await setStatus.run({ bookId: book.id, status: "finished", book })))
        return Alert.alert("Not saved", "Your finished book could not be saved. Try again.");
      haptic.success();
      setAsking(true);
    },
    sheet:
      asking && book ? (
        <DiarySheet
          finished={book}
          onClose={(ratingHalf) => {
            setAsking(false);
            showCard(book, ratingHalf);
          }}
        />
      ) : null,
  };
}
