import { Pressable, Text, View } from "react-native";
import type { Icon } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export function UnderlineTabs<T extends string>({
  tabs,
  active,
  onChange,
  className = "",
}: {
  tabs: readonly { key: T; label: string; Icon?: Icon }[];
  active: T;
  onChange: (key: T) => void;
  className?: string;
}) {
  const colors = useColors();
  return (
    <View accessibilityRole="tablist" className={`flex-row ${className}`}>
      {tabs.map(({ key, label, Icon }) => {
        const selected = active === key;
        const color = selected ? colors.brandText : colors.textTertiary;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            className="flex-1 flex-row py-2 items-center justify-center gap-1"
            style={{
              borderBottomWidth: 2,
              borderBottomColor: selected ? colors.borderInteractive : colors.borderSubtle,
            }}
          >
            {Icon ? <Icon color={color} size={14} /> : null}
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
