import { ScrollView } from "react-native";
import type * as W from "@foxing/types";
import { STATUS_SHELVES } from "@/components/library/library-types";
import { Pill } from "@/components/ui/pill";

export function ShelfTabs({
  activeShelf,
  counts,
  shelves,
  onSelectShelf,
  onLongPressShelf,
  onNewShelf,
}: {
  /** A status, or the id of a shelf the reader made. */
  activeShelf: string;
  /** Each book's shelf; the numbers beside the names wait for it. */
  counts: Record<string, W.ShelfStatus> | undefined;
  shelves: W.Shelf[];
  onSelectShelf: (shelf: string) => void;
  onLongPressShelf: (shelf: W.Shelf) => void;
  onNewShelf: () => void;
}) {
  return (
    <ScrollView
      horizontal
      style={{ flexGrow: 0 }}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 12, gap: 4, paddingBottom: 4 }}
    >
      {STATUS_SHELVES.map((s) => {
        const n = Object.values(counts ?? {}).filter((status) => status === s.status).length;
        return (
          <Pill
            key={s.status}
            snug
            label={n > 0 ? `${s.label} ${n}` : s.label}
            active={activeShelf === s.status}
            onPress={() => onSelectShelf(s.status)}
          />
        );
      })}
      {shelves.map((s) => (
        <Pill
          key={s.id}
          snug
          label={s.name}
          active={activeShelf === s.id}
          onPress={() => onSelectShelf(s.id)}
          hold={{ label: "Delete shelf", onPress: () => onLongPressShelf(s) }}
        />
      ))}
      <Pill snug label="New shelf" onPress={onNewShelf} />
    </ScrollView>
  );
}
