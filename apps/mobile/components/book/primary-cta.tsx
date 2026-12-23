import type * as W from "@foxing/types";
import { Pressable, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** What a book's page offers first: the reader's next step with it. Only a book Foxing has can be read; the rest are for the shelf. */
export function PrimaryCta({
  userBook,
  readable,
  onShelve,
  onRead,
}: {
  userBook: W.MyBookState | null;
  readable: boolean;
  onShelve: () => void;
  onRead: () => void;
}) {
  const colors = useColors();
  const status = userBook?.status;
  const percent = Math.round(userBook?.progressPct ?? 0);
  const label = !status
    ? "Add to library"
    : !readable
      ? "Change shelf"
      : status === "finished"
        ? "Read again"
        : status === "reading"
          ? `Continue reading, ${percent}%`
          : percent > 0
            ? `Resume reading, ${percent}%`
            : "Start reading";
  return (
    <Pressable
      onPress={status && readable ? onRead : onShelve}
      accessibilityRole="button"
      className="py-4 rounded-full"
      style={{ backgroundColor: colors.brandUi, marginTop: 12, alignItems: "center" }}
    >
      <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textOnBrand }}>
        {label}
      </Text>
    </Pressable>
  );
}
