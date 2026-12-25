import { View, Text, Pressable } from "react-native";
import { Line } from "@/components/ui/form-parts";
import { SheetScaffold, useAfterClose } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Radius } from "@/constants/shape";
import { Fonts } from "@/constants/fonts";

export function BottomSheetMenu({
  visible,
  title,
  items,
  onClose,
}: {
  visible: boolean;
  title: string;
  items: Array<{
    id: string;
    label: string;
    Icon?: React.ComponentType<{ color: string; size: number; weight?: "regular" }>;
    onPress: () => void;
  }>;
  onClose: () => void;
}) {
  const { choose, onDismiss } = useAfterClose(onClose);
  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      variant="bottom"
      title={title}
    >
      {items.map((item) => (
        <MenuRow
          key={item.id}
          Icon={item.Icon}
          label={item.label}
          onPress={() => choose(item.onPress)}
        />
      ))}
    </SheetScaffold>
  );
}

/** One thing to choose in a sheet: its icon, its name, and a line under it when it needs one. */
export function MenuRow({
  Icon,
  label,
  hint,
  disabled,
  onPress,
}: {
  Icon?: React.ComponentType<{ color: string; size: number; weight?: "regular" }>;
  label: string;
  hint?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      className="flex-row items-center px-5"
      style={{ minHeight: 56, paddingVertical: 8 }}
    >
      {Icon ? (
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: Radius,
            backgroundColor: colors.bgSunken,
            alignItems: "center",
            justifyContent: "center",
            marginRight: 12,
          }}
        >
          <Icon color={colors.brandUi} size={16} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}>
          {label}
        </Text>
        {hint ? <Line>{hint}</Line> : null}
      </View>
    </Pressable>
  );
}
