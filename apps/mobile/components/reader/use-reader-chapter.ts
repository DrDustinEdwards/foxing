// The chapter on the reader's page, and finishing it: the bars name it, say what is left of it, and lead to the next one.
import { useBookChapters, useFinishChapter } from "@foxing/client";
import { useRouter } from "expo-router";
import { decodeLocator } from "@/components/reader/readium-helpers";
import { bodyChapters, chapterAt } from "@/lib/chapters";

export function useReaderChapter(
  id: string,
  bookId: string,
  place: { href: string },
  spot: string | null,
) {
  const router = useRouter();
  const list = useBookChapters(bookId).data;
  const finish = useFinishChapter();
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
    finishing: finish.pending,
    failed: finish.error,
    async finish() {
      const done = await finish.run({ bookId, chapterId: at.chapter.id });
      if (done) router.replace(`/finished?id=${id}&chapter=${encodeURIComponent(at.chapter.id)}`);
    },
  };
}
