import { View, Text, Pressable } from "react-native";
import { SheetScaffold, useAfterClose } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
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
  const colors = useColors();
  const { choose, onDismiss } = useAfterClose(onClose);
  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      variant="bottom"
      scroll={false}
      title={title}
    >
      {items.map((item, i) => (
        <Pressable
          accessibilityRole="button"
          key={item.id}
          onPress={() => choose(item.onPress)}
          className="flex-row items-center px-5"
          style={{
            minHeight: 56,
            borderTopWidth: i === 0 ? 0 : 1,
            borderTopColor: colors.borderSubtle,
          }}
        >
          {item.Icon ? (
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 10,
                backgroundColor: colors.brandSubtle,
                alignItems: "center",
                justifyContent: "center",
                marginRight: 12,
              }}
            >
              <item.Icon color={colors.brandUi} size={16} />
            </View>
          ) : null}
          <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}>
            {item.label}
          </Text>
        </Pressable>
      ))}
    </SheetScaffold>
  );
}
