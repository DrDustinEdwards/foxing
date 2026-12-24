import { ScrollView } from "react-native";
import type * as W from "@foxing/types";
import { STATUS_SHELVES, type ShelfKey } from "@/components/library/library-types";
import { Pill } from "@/components/ui/pill";

export function ShelfTabs({
  activeShelf,
  counts,
  shelves,
  onSelectShelf,
  onLongPressShelf,
  onNewShelf,
}: {
  activeShelf: ShelfKey;
  /** Each book's shelf; the numbers beside the names wait for it. */
  counts: Record<string, W.ShelfStatus> | undefined;
  shelves: W.Shelf[];
  onSelectShelf: (shelf: ShelfKey) => void;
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
        const active = activeShelf.kind === "status" && activeShelf.status === s.status;
        const n = Object.values(counts ?? {}).filter((status) => status === s.status).length;
        return (
          <Pill
            key={s.status}
            snug
            label={n > 0 ? `${s.label} ${n}` : s.label}
            active={active}
            onPress={() => onSelectShelf({ kind: "status", status: s.status, label: s.label })}
          />
        );
      })}
      {shelves.map((s) => {
        const active = activeShelf.kind === "custom" && activeShelf.shelfId === s.id;
        return (
          <Pill
            key={s.id}
            snug
            label={s.name}
            active={active}
            onPress={() => onSelectShelf({ kind: "custom", shelfId: s.id, label: s.name })}
            hold={{ label: "Delete shelf", onPress: () => onLongPressShelf(s) }}
          />
        );
      })}
      <Pill snug label="New shelf" onPress={onNewShelf} />
    </ScrollView>
  );
}
