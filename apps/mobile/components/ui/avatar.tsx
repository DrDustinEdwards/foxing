import { Image, type StyleProp, Text, View, type ViewStyle } from "react-native";
import { Colors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A reader without a picture gets one of these, the same one each time. */
const { avatarLilac, avatarGold, avatarTeal, inkFill, whiteFill } = Colors.light;
const TINTS = [
  { fill: avatarLilac, ink: inkFill },
  { fill: avatarGold, ink: inkFill },
  { fill: avatarTeal, ink: whiteFill },
  { fill: inkFill, ink: whiteFill },
];

export function Avatar({
  profile,
  size,
  style,
}: {
  profile: { avatarUrl?: string | null; displayName: string | null; username: string } | null;
  size: number;
  style?: StyleProp<ViewStyle>;
}) {
  // By whole characters: a name can begin with one that is two units long, such as an emoji.
  const initial =
    Array.from(profile?.displayName || profile?.username || "?")[0]?.toUpperCase() ?? "?";
  const tint =
    TINTS[
      Array.from(profile?.username ?? "").reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length
    ]!;
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tint.fill,
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        },
        style,
      ]}
    >
      {profile?.avatarUrl ? (
        <Image source={{ uri: profile.avatarUrl }} style={{ width: "100%", height: "100%" }} />
      ) : (
        <Text
          style={{
            fontFamily: Fonts.heavy,
            fontSize: size * 0.42,
            color: tint.ink,
          }}
        >
          {initial}
        </Text>
      )}
    </View>
  );
}
