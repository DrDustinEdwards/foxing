import { useColors } from "@/constants/colors";
import { Pressable, Text } from "react-native";
import { Fonts } from "@/constants/fonts";
import type * as W from "@foxing/types";
import { BottomSheetMenu } from "@/components/book/bottom-sheet-menu";
import { STATUS_SHELVES } from "@/components/library/library-types";
import { confirmAct } from "@/components/ui/form-parts";

export function BulkActionButton({
  Icon,
  label,
  onPress,
  disabled,
  destructive,
}: {
  Icon: React.ComponentType<{ color: string; size: number; weight?: "regular" | "fill" }>;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const colors = useColors();
  const tint = disabled ? colors.textSecondary : destructive ? colors.error : colors.brandText;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={disabled ? { disabled: true } : undefined}
      className="items-center"
      style={{ paddingHorizontal: 10, paddingVertical: 6, opacity: disabled ? 0.4 : 1, flex: 1 }}
    >
      <Icon color={tint} size={20} />
      <Text
        style={{
          fontFamily: Fonts.uiMedium,
          fontSize: 12,
          color: tint,
          marginTop: 2,
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function BulkShelfPicker({
  visible,
  shelves,
  onClose,
  onMove,
  onAdd,
}: {
  visible: boolean;
  /** The reader's own shelves the books can go on, beside the one they are on now. */
  shelves: W.Shelf[];
  onClose: () => void;
  onMove: (status: W.ShelfStatus) => void;
  onAdd: (shelfId: string) => void;
}) {
  return (
    <BottomSheetMenu
      visible={visible}
      title="Move to shelf"
      onClose={onClose}
      items={[
        ...STATUS_SHELVES.map((s) => ({
          id: s.status as string,
          label: s.label,
          onPress: () => onMove(s.status),
        })),
        ...shelves.map((s) => ({
          id: s.id,
          label: `Add to ${s.name}`,
          onPress: () => onAdd(s.id),
        })),
      ]}
    />
  );
}

/** Asks before a book goes off the shelves; `what` is "this book" or "3 books". */
export const confirmTakeOff = (what: string, perform: () => void, also: string[] = []) =>
  confirmAct({
    title: `Take ${what} off your shelves?`,
    body: ["The place reached goes too. Highlights and notes stay.", ...also],
    action: "Take off",
    cancelLabel: "Cancel",
    destructive: true,
    perform,
  });
