// Finishing a book, from its page or its last chapter: the shelf, how it was, then the card to share and the next of its series.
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
  { series, leave }: { series?: { name: string | null; next: BookRef | null }; leave?: boolean },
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
      },
    };
    if (leave) router.replace(card);
    else router.push(card);
    const next = series?.next;
    if (!next) return;
    setTimeout(() => {
      Alert.alert(
        `Next in ${series.name ?? "the series"}`,
        `${next.title} is up next. Add it to your library?`,
        [
          { text: "Maybe later", style: "cancel" },
          {
            text: "Add to Want to read",
            onPress: () => setStatus.fire({ bookId: next.id, status: "want", book: next }),
          },
          { text: "Open", onPress: () => router.push(`/book/${next.slug}`) },
        ],
      );
    }, 600);
  };

  return {
    finish() {
      if (!book) return;
      setStatus.fire({ bookId: book.id, status: "finished", book });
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
