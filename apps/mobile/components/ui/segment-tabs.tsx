import { Pressable, Text, View } from "react-native";
import type { Icon } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A few views of one page, side by side; the one shown is filled. */
export function SegmentTabs<T extends string>({
  tabs,
  active,
  onChange,
  onCard,
  className = "",
}: {
  tabs: readonly { key: T; label: string; Icon?: Icon }[];
  active: T;
  onChange: (key: T) => void;
  /** On a white card, where an unpicked tab needs its own shade to be seen. */
  onCard?: boolean;
  className?: string;
}) {
  const colors = useColors();
  return (
    <View accessibilityRole="tablist" className={`flex-row ${className}`} style={{ gap: 6 }}>
      {tabs.map(({ key, label, Icon }) => {
        const selected = active === key;
        const color = selected ? colors.bgSurface : colors.textPrimary;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            className="flex-1 flex-row items-center justify-center gap-1 rounded-lg"
            style={{
              minHeight: 46,
              backgroundColor: selected
                ? colors.textPrimary
                : onCard
                  ? colors.fill
                  : colors.bgSurface,
            }}
          >
            {Icon ? <Icon color={color} size={16} /> : null}
            <Text style={{ fontFamily: Fonts.strong, fontSize: 15, color }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
