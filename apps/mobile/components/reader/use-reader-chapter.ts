// The chapter on the reader's page, and finishing it: the bars name it, say what is left of it, and lead to the next one.
import { keys, useBookChapters } from "@foxing/client";
import type { BookChapters } from "@foxing/types";
import { useRouter } from "expo-router";
import { decodeLocator } from "@/components/reader/readium-helpers";
import { queryClient, queueWrite } from "@/lib/api";
import { bodyChapters, chapterAt } from "@/lib/chapters";

export function useReaderChapter(
  id: string,
  bookId: string,
  readId: string | null,
  place: { href: string },
  spot: string | null,
) {
  const router = useRouter();
  const list = useBookChapters(bookId).data;
  const progression =
    (decodeLocator(spot ?? undefined)?.locations as { progression?: number } | undefined)
      ?.progression ?? 0;
  const at = chapterAt(list?.chapters ?? [], place.href, progression);
  const body = bodyChapters(list);
  const index = at ? body.findIndex((c) => c.id === at.chapter.id) : -1;
  if (!at || index < 0) return null;
  const minutes = at.chapter.minutes;
  return {
    number: index + 1,
    minutesLeft: minutes === null ? null : Math.max(1, Math.round(minutes * (1 - at.through))),
    through: at.through,
    next: body[index + 1] ?? null,
    /** Kept on the phone first, so a chapter finished with no connection counts too. */
    async finish() {
      const chapterId = at.chapter.id;
      const kept = await queueWrite({
        resource: "reader_chapter",
        verb: "create",
        payload: { bookId, chapterId, finishedAt: Date.now() },
      });
      if (!kept) return;
      queryClient.setQueryData<BookChapters>(
        keys.chapters(bookId),
        (d) => d && { ...d, finished: [...new Set([...(d.finished ?? []), chapterId])] },
      );
      router.replace({
        pathname: "/finished",
        params: { id, chapter: chapterId, ...(readId && { read: readId }) },
      });
    },
  };
}
