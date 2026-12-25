import { useColors } from "@/constants/colors";
import { Pressable, Text, View } from "react-native";
import { Fonts } from "@/constants/fonts";
import { useState } from "react";
import { Title } from "@/components/ui/title";

export function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <Title size={28} style={{ marginTop: 26, marginBottom: 10, paddingHorizontal: 16 }}>
      {children}
    </Title>
  );
}

const FOLDED = 4;

/** Longer writing, folded until the reader asks for the rest. */
export function ExpandableText({ text }: { text: string }) {
  const colors = useColors();
  const [expanded, setExpanded] = useState(false);
  const [lines, setLines] = useState(0);
  const style = {
    fontFamily: Fonts.ui,
    fontSize: 16,
    color: colors.textPrimary,
    lineHeight: 24,
  };
  return (
    <View>
      {/* The whole text, laid out unseen: a folded Text reports only the lines it shows on Android. */}
      <Text
        style={[style, { position: "absolute", left: 0, right: 0, opacity: 0 }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        onTextLayout={(e) => setLines(e.nativeEvent.lines.length)}
      >
        {text}
      </Text>
      <Text style={style} numberOfLines={expanded ? undefined : FOLDED}>
        {text}
      </Text>
      {lines > FOLDED ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((v) => !v)}
          hitSlop={15}
        >
          <Text
            style={{
              fontFamily: Fonts.uiMedium,
              fontSize: 12,
              color: colors.brandText,
              marginTop: 4,
            }}
          >
            {expanded ? "Show less" : "Show more"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
