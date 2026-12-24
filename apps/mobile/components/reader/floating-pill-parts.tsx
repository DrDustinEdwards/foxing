import { type Icon, Lock } from "phosphor-react-native";
import { Pressable, Text, View } from "react-native";
import { useColors } from "@/constants/colors";
import { Radius } from "@/constants/shape";
import { Fonts } from "@/constants/fonts";

export function PillAction({
  Icon,
  label,
  onPress,
  primary,
  locked,
}: {
  Icon: Icon;
  label: string;
  onPress: () => void;
  /** The one with its words beside its icon. */
  primary?: boolean;
  locked?: boolean;
}) {
  const colors = useColors();
  const color = primary ? colors.textPrimary : colors.brandText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={locked ? `${label}, Plus feature` : label}
      onPress={onPress}
      hitSlop={{ top: 4, bottom: 4 }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: primary ? 12 : 10,
        paddingVertical: 10,
        borderRadius: Radius,
        backgroundColor: primary ? colors.bgSunken : "transparent",
      }}
    >
      <View>
        <Icon color={color} size={18} />
        {locked ? <LockBadge /> : null}
      </View>
      {primary ? (
        <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color, marginLeft: 6 }}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function LockBadge({ size = 13 }: { size?: number }) {
  const colors = useColors();
  return (
    <View
      style={{
        position: "absolute",
        top: -size * 0.4,
        right: -size * 0.5,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.bgSurface,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Lock color={colors.brandText} size={Math.round(size * 0.7)} weight="fill" />
    </View>
  );
}
