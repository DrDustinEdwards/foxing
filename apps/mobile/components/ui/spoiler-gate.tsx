import { type ReactNode, useState } from "react";
import { Pressable, Text } from "react-native";
import { Eye, EyeSlash } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** Beside the switch with which a writer marks what they wrote. */
export const SPOILER_SWITCH = "Gives something away: cover it until a reader asks";

/** What someone wrote; when it `covers` something, behind a veil until the reader taps. `children` come after it, under the same veil. */
export function SpoilerGate({
  covers,
  body,
  children,
}: {
  covers: boolean;
  body?: string | null;
  children?: ReactNode;
}) {
  const colors = useColors();
  const [shown, setShown] = useState(false);
  if (covers && !shown) {
    return (
      <Pressable
        onPress={() => setShown(true)}
        accessibilityRole="button"
        className="flex-row items-center"
        style={{
          paddingVertical: 12,
          paddingHorizontal: 10,
          borderRadius: 8,
          backgroundColor: colors.bgSelected,
          borderColor: colors.borderBrand,
          borderWidth: 1,
          borderStyle: "dashed",
          gap: 8,
        }}
      >
        <EyeSlash color={colors.brandText} size={14} weight="regular" />
        <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.brandText }}>
          Contains spoilers. Tap to read.
        </Text>
      </Pressable>
    );
  }
  return (
    <>
      {body ? (
        <Text
          style={{
            fontFamily: Fonts.body,
            fontSize: 14,
            color: colors.textPrimary,
            lineHeight: 21,
          }}
        >
          {body}
        </Text>
      ) : null}
      {children}
      {covers ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setShown(false)}
          hitSlop={12}
          className="flex-row items-center gap-1 mt-2"
        >
          <Eye color={colors.textTertiary} size={12} />
          <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary }}>
            Cover it again
          </Text>
        </Pressable>
      ) : null}
    </>
  );
}
