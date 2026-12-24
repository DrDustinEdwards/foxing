// A book's chapters as bars, the shortest and longest in words, and what the book is about.
import { useBookChapters } from "@foxing/client";
import { Text, View } from "react-native";
import { ChapterBars } from "@/components/book/chapter-bars";
import { ExpandableText } from "@/components/book/book-detail-parts";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { bodyChapters, chaptersRead, readingTime } from "@/lib/chapters";

export function BookLength({
  bookId,
  description,
  percent,
}: {
  bookId: string;
  description: string | null;
  /** How far the reader is, by their shelf; the chapters behind them are drawn as read. */
  percent: number;
}) {
  const colors = useColors();
  const chapters = bodyChapters(useBookChapters(bookId).data);
  const timed = chapters.flatMap((c) => (c.minutes === null ? [] : [c.minutes]));
  const bars = timed.length > 1;
  if (!bars && !description) return null;
  const small = { fontFamily: Fonts.ui, fontSize: 14, color: colors.textSecondary };
  return (
    <View
      className="mx-4 mt-3 rounded-lg p-4 bg-bg-surface-light dark:bg-bg-surface-dark"
      style={{ gap: 12 }}
    >
      {bars ? (
        <>
          <ChapterBars
            chapters={chapters}
            read={chaptersRead(chapters, percent)}
            label={`${chapters.length} chapters`}
          />
          <View className="flex-row flex-wrap justify-between" style={{ columnGap: 12 }}>
            <Text style={small}>Shortest chapter, {readingTime(Math.min(...timed))}</Text>
            <Text style={small}>Longest, {readingTime(Math.max(...timed))}</Text>
          </View>
        </>
      ) : null}
      {description ? <ExpandableText text={description} /> : null}
    </View>
  );
}
