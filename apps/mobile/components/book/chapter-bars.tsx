import type * as W from "@foxing/types";
import { View } from "react-native";
import { Avatar } from "@/components/ui/avatar";
import { useColors } from "@/constants/colors";

const HEIGHT = 48;

/**
 * A book as one bar for each chapter, each as tall as the chapter is long: read, the ones picked for now, and unread. `onFox`
 * draws it on the fox field of a finished screen. `people` stand on the bar of the chapter they are in.
 */
export function ChapterBars({
  chapters,
  read,
  picked = 0,
  onFox,
  people = [],
  label,
}: {
  chapters: Pick<W.BookChapter, "id" | "minutes">[];
  read: number;
  picked?: number;
  onFox?: boolean;
  people?: { at: number; profile: W.ProfileSummary | null }[];
  label: string;
}) {
  const colors = useColors();
  const longest = Math.max(1, ...chapters.map((c) => c.minutes ?? 1));
  if (chapters.length === 0) return null;
  const color = (i: number) => {
    if (onFox) return colors.textOnField;
    if (i < read) return colors.textPrimary;
    return i < read + picked ? colors.brandUi : colors.bgSunken;
  };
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
        height: HEIGHT + (people.length > 0 ? 30 : 0),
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
                opacity: onFox && i >= read ? 0.35 : 1,
              }}
            />
            {people
              .filter((p) => p.at === i)
              .slice(0, 1)
              .map((p) => (
                <View key="who" style={{ position: "absolute", bottom: height + 4, width: 26 }}>
                  <Avatar profile={p.profile} size={26} />
                </View>
              ))}
          </View>
        );
      })}
    </View>
  );
}
