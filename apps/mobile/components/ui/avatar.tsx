import { Image, type StyleProp, Text, View, type ViewStyle } from "react-native";
import { Fonts } from "@/constants/fonts";

/** A reader without a picture gets one of these, the same one each time. */
const TINTS = [
  { fill: "#CBB8E6", ink: "#1B1B1D" },
  { fill: "#E4B53E", ink: "#1B1B1D" },
  { fill: "#1E5561", ink: "#FFFFFF" },
  { fill: "#1B1B1D", ink: "#FFFFFF" },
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
  const initial = (profile?.displayName || profile?.username || "?")[0]?.toUpperCase() ?? "?";
  const tint =
    TINTS[Array.from(profile?.username ?? "").reduce((n, c) => n + c.charCodeAt(0), 0) % 4];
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
