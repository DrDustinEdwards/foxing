import type * as W from "@foxing/types";
import { View } from "react-native";
import { Avatar } from "@/components/ui/avatar";
import { useColors } from "@/constants/colors";

const HEIGHT = 48;
const FACE = 26;
const STACK = 3;

/**
 * A book as one bar for each chapter, each as tall as the chapter is long: read, the ones picked for now, and unread. `onFox`
 * draws it on the fox field of a finished screen. `people` stand on the bar of the chapter they are in, up to three to a bar.
 */
export function ChapterBars({
  chapters,
  read,
  picked = 0,
  onFox,
  people,
  label,
}: {
  chapters: Pick<W.BookChapter, "id" | "minutes">[];
  /** How many are read from the first, or which ones. */
  read: number | ReadonlySet<string>;
  picked?: number;
  onFox?: boolean;
  people?: ReadonlyMap<number, W.ReadPerson[]>;
  label: string;
}) {
  const colors = useColors();
  const longest = Math.max(1, ...chapters.map((c) => c.minutes ?? 1));
  if (chapters.length === 0) return null;
  const isRead = (i: number) => (typeof read === "number" ? i < read : read.has(chapters[i]!.id));
  const color = (i: number) => {
    if (onFox) return colors.textOnField;
    if (isRead(i)) return colors.textPrimary;
    return typeof read === "number" && i < read + picked ? colors.brandUi : colors.bgSunken;
  };
  const stack = Math.min(STACK, Math.max(0, ...[...(people?.values() ?? [])].map((p) => p.length)));
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{
        flexDirection: "row",
        alignItems: "flex-end",
        // A very long book's bars touch, so all of them stay on the page.
        gap: chapters.length > 60 ? 0 : 2,
        height: HEIGHT + stack * (FACE + 4),
      }}
    >
      {chapters.map((c, i) => {
        const height = Math.round(14 + ((c.minutes ?? 1) / longest) * (HEIGHT - 14));
        return (
          <View key={c.id} style={{ flex: 1, alignItems: "center" }}>
            <View
              style={{
                alignSelf: "stretch",
                height,
                borderRadius: 2,
                backgroundColor: color(i),
                opacity: onFox && !isRead(i) ? 0.35 : 1,
              }}
            />
            {people?.get(i) ? (
              <View style={{ position: "absolute", bottom: height + 4, width: FACE, gap: 4 }}>
                {people
                  .get(i)!
                  .slice(0, STACK)
                  .map((p) => (
                    <Avatar key={p.userId} profile={p.profile} size={FACE} />
                  ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
