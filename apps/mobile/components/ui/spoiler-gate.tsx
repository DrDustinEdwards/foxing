import { type ReactNode, useState } from "react";
import { Pressable, Text } from "react-native";
import { Eye, EyeSlash } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";

export const SPOILER_PROMPT = "Contains spoilers. Tap to read.";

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
          minHeight: 44,
          paddingVertical: 12,
          paddingHorizontal: 10,
          borderRadius: Radius,
          backgroundColor: colors.bgSunken,
          gap: 8,
        }}
      >
        <EyeSlash color={colors.textPrimary} size={14} weight="regular" />
        <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}>
          {SPOILER_PROMPT}
        </Text>
      </Pressable>
    );
  }
  return (
    <>
      {body ? (
        <Text
          style={{
            fontFamily: Fonts.ui,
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
          hitSlop={15}
          className="flex-row items-center gap-1 mt-2"
        >
          <Eye color={colors.textSecondary} size={12} />
          <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}>
            Cover it again
          </Text>
        </Pressable>
      ) : null}
    </>
  );
}
