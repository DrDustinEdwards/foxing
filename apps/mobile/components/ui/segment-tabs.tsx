import { Pressable, Text, View } from "react-native";
import type { Icon } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A few views of one page, side by side; the one shown is filled, and pressing it does nothing. */
export function SegmentTabs<T extends string>({
  tabs,
  active,
  onChange,
  onCard,
  track,
  className = "",
}: {
  tabs: readonly { key: T; label: string; Icon?: Icon }[];
  active: T;
  onChange: (key: T) => void;
  /** On a white card, where an unpicked tab needs its own shade to be seen. */
  onCard?: boolean;
  /** The tabs sit in one white bar, and only the one picked is filled. */
  track?: boolean;
  className?: string;
}) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="tablist"
      className={`flex-row ${track ? "rounded-lg p-1" : ""} ${className}`}
      style={track ? { backgroundColor: colors.bgSurface } : { gap: 6 }}
    >
      {tabs.map(({ key, label, Icon }) => {
        const selected = active === key;
        const color = selected ? colors.bgSurface : colors.textPrimary;
        return (
          <Pressable
            key={key}
            onPress={() => selected || onChange(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            className="flex-1 flex-row items-center justify-center gap-1 rounded-lg"
            style={{
              minHeight: 46,
              paddingHorizontal: 4,
              paddingVertical: 6,
              backgroundColor: selected
                ? colors.textPrimary
                : track
                  ? "transparent"
                  : onCard
                    ? colors.fill
                    : colors.bgSurface,
            }}
          >
            {Icon ? <Icon color={color} size={16} /> : null}
            {/* A label too long for its share of the row wraps inside its own tab. */}
            <Text
              style={{
                flexShrink: 1,
                textAlign: "center",
                fontFamily: Fonts.strong,
                fontSize: 15,
                color,
              }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
