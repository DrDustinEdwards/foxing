import { sentence } from "@/lib/words";
import { CARD } from "@/components/ui/card";
import { useBookChapters } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { ChapterBars } from "@/components/book/chapter-bars";
import { CoverBox } from "@/components/book/cover-box";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { SegmentTabs } from "@/components/ui/segment-tabs";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { bodyChapters, chaptersRead, minutesOf, readingTime } from "@/lib/chapters";

const PICKS = [
  { key: "1", label: "1 chapter" },
  { key: "2", label: "2 chapters" },
  { key: "3", label: "3 chapters" },
] as const;

/** "chapter 9", "chapters 9 and 10", "chapters 9, 10, and 11". */
function range(from: number, count: number): string {
  if (count === 1) return `chapter ${from}`;
  if (count === 2) return `chapters ${from} and ${from + 1}`;
  return `chapters ${from}, ${from + 1}, and ${from + 2}`;
}

/** The book a reader is on, what tonight's reading takes, and the one button that opens it. */
export function TonightCard({
  book,
  at,
  lines = [],
  action,
  onBook,
  onRead,
}: {
  book: { id: string; title: string; author: string; coverUrl: string | null };
  /** Where the reader is: by the shelf's percent, or the read's chapter for today. */
  at: { percent: number } | { chapterId: string };
  lines?: string[];
  /** In place of the chapters to read, for a book Foxing has no text of, or a read with nothing open. */
  action?: string;
  onBook: () => void;
  /** `chapterId` is the chapter to open at; none, and the book opens where the reader left it. */
  onRead: (chapterId?: string) => void;
}) {
  const colors = useColors();
  const chapters = bodyChapters(useBookChapters(book.id).data);
  const [pick, setPick] = useState<(typeof PICKS)[number]["key"]>("1");
  // -1: the read's chapter is not in the list, so no chapter can be named for it.
  const read =
    "percent" in at
      ? chaptersRead(chapters, at.percent)
      : chapters.findIndex((c) => c.id === at.chapterId);
  const tonight = read < 0 ? [] : chapters.slice(read, read + Number(pick));
  const minutes = minutesOf(tonight);
  const left = minutesOf(chapters.slice(read));
  const chosen = tonight.length > 0 && !action;
  return (
    <View className={CARD} style={{ marginHorizontal: 12 }}>
      <View style={{ padding: 18, gap: 16 }}>
        {/* The title is printed on the cover, so the cover is never cropped; beside the words, it leaves the button high. */}
        <View className="flex-row" style={{ gap: 16 }}>
          {book.coverUrl ? (
            <Pressable
              style={{ width: "42%" }}
              // The title beside it is the link a screen reader hears; this is the same one for a thumb.
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              onPress={onBook}
            >
              <CoverBox uri={book.coverUrl} width="100%" />
            </Pressable>
          ) : null}
          <View style={{ flex: 1, gap: 12 }}>
            <Pressable style={{ minHeight: 44 }} accessibilityRole="link" onPress={onBook}>
              <Text
                numberOfLines={4}
                style={{ fontFamily: Fonts.strong, fontSize: 22, color: colors.textPrimary }}
              >
                {book.title}
              </Text>
              {book.author ? (
                <Text
                  numberOfLines={2}
                  style={{ fontFamily: Fonts.ui, fontSize: 16, color: colors.textSecondary }}
                >
                  {book.author}
                </Text>
              ) : null}
            </Pressable>
            {chosen && minutes > 0 ? (
              <Title size={56} color={colors.brandText} accessibilityRole="text">
                {minutes} min
              </Title>
            ) : null}
          </View>
        </View>
        {lines.length > 0 ? (
          <View style={{ gap: 4 }}>
            {lines.map((line) => (
              <Text
                key={line}
                style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textSecondary }}
              >
                {line}
              </Text>
            ))}
          </View>
        ) : null}
        {chosen && "percent" in at && chapters.length - read > 1 ? (
          <SegmentTabs
            tabs={PICKS.slice(0, chapters.length - read)}
            active={pick}
            onChange={setPick}
            onCard
          />
        ) : null}
        <Button
          wide
          label={
            action ?? (chosen ? `Read ${range(read + 1, tonight.length)}` : "Continue reading")
          }
          // The first chapter picked opens at the reader's own place in it, or at its start.
          onPress={() => onRead(chosen ? tonight[0]!.id : undefined)}
        />
        {chapters.length > 0 && read >= 0 ? (
          <>
            <ChapterBars
              chapters={chapters}
              read={read}
              picked={chosen ? tonight.length : 0}
              label={`${book.title}: ${Math.max(0, read)} of ${chapters.length} chapters read, drawn by length`}
            />
            <View className="flex-row justify-between" style={{ gap: 12 }}>
              <Text style={{ fontFamily: Fonts.ui, fontSize: 14, color: colors.textSecondary }}>
                {read} of {count(chapters.length, "chapter")} read
              </Text>
              {left > 0 ? (
                <Text style={{ fontFamily: Fonts.ui, fontSize: 14, color: colors.textSecondary }}>
                  {sentence(readingTime(left))} left
                </Text>
              ) : null}
            </View>
          </>
        ) : "percent" in at ? (
          <ProgressBar ratio={at.percent / 100} />
        ) : null}
      </View>
    </View>
  );
}
