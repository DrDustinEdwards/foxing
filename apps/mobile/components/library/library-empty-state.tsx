import { View, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import type * as W from "@foxing/types";

function statusMessage(status: W.ShelfStatus | null): string {
  switch (status) {
    case "reading":
      return "You're not reading anything yet.";
    case "want":
      return "Your reading list is empty.";
    case "finished":
      return "You haven't finished a book yet.";
    case "paused":
      return "Nothing paused.";
    case "abandoned":
      return "Nothing abandoned.";
    default:
      return "This shelf is empty.";
  }
}

/** `status` is null on a shelf the reader made. */
export function LibraryEmptyState({ status }: { status: W.ShelfStatus | null }) {
  const colors = useColors();
  return (
    <View className="items-center mt-12 px-8">
      <Text
        style={{
          fontFamily: Fonts.ui,
          fontSize: 14,
          color: colors.textSecondary,
          textAlign: "center",
        }}
      >
        {statusMessage(status)}
      </Text>
    </View>
  );
}
