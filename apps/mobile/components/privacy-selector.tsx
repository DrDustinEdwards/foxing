import type { NoteVisibility } from "@foxing/types";
import { View, Text, Pressable } from "react-native";
import { Globe, Heart, UsersThree, Lock } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export type PrivacyTier = NoteVisibility;

interface PrivacySelectorProps {
  value: PrivacyTier;
  onChange: (next: PrivacyTier) => void;
  /** The read the reader holds a seat in for this book; without one a note cannot be shared with a read. */
  readId?: string | null;
  /** That read's name, shown in place of "My read" where it is known: a reader can be in several. */
  readName?: string;
  dense?: boolean;
}

const OPTIONS: Array<{
  id: PrivacyTier;
  label: string;
  Icon: React.ComponentType<{ color: string; size: number }>;
}> = [
  { id: "public", label: "Public", Icon: Globe },
  { id: "friends", label: "Close friends", Icon: Heart },
  { id: "read", label: "My read", Icon: UsersThree },
  { id: "private", label: "Private", Icon: Lock },
];

export function PrivacySelector({
  value,
  onChange,
  readId,
  readName,
  dense,
}: PrivacySelectorProps) {
  const colors = useColors();
  const padX = dense ? 10 : 14;
  const fontSize = dense ? 12 : 13;
  return (
    <View
      className="flex-row flex-wrap"
      style={{ gap: 6 }}
      accessibilityRole="radiogroup"
      accessibilityLabel="Privacy"
    >
      {OPTIONS.filter((o) => o.id !== "read" || readId).map((o) => {
        const active = o.id === value;
        // Selected is the text color with the surface on it, as on Pill and SegmentTabs.
        const color = active ? colors.bgSurface : colors.textSecondary;
        return (
          <Pressable
            key={o.id}
            onPress={() => onChange(o.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            className="flex-row items-center justify-center rounded-lg"
            style={{
              minHeight: 44,
              paddingHorizontal: padX,
              // It sits on a white card (the reader's pill, a highlight), where an unpicked one needs its own shade to be seen.
              backgroundColor: active ? colors.textPrimary : colors.fill,
              gap: 6,
            }}
          >
            <o.Icon color={color} size={dense ? 13 : 14} />
            <Text numberOfLines={1} style={{ fontFamily: Fonts.uiMedium, fontSize, color }}>
              {(o.id === "read" && readName) || o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The tier for a stored audience (the reader's default for new highlights); anything unknown is private. */
export function visibilityToPrivacy(v: string | null | undefined): PrivacyTier {
  return v === "public" || v === "friends" ? v : "private";
}
