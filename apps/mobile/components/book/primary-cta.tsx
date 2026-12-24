import type * as W from "@foxing/types";
import { View } from "react-native";
import { Button } from "@/components/ui/button";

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
    <View style={{ marginTop: 12 }}>
      <Button wide label={label} onPress={status && readable ? onRead : onShelve} />
    </View>
  );
}
