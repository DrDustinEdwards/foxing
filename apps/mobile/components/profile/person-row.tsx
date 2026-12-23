import { Pressable, Text, View } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Avatar } from "@/components/ui/avatar";
import { CARD } from "@/components/ui/card";
import { personName } from "@foxing/client/read-words";

export function PersonRow({
  person,
  onPress,
  action,
}: {
  person: { username: string; displayName: string | null; avatarUrl?: string | null };
  /** Leave out for a row that opens nothing, such as a blocked person. */
  onPress?: () => void;
  action?: React.ReactNode;
}) {
  const colors = useColors();
  const name = personName(person);
  return (
    // The action sits beside the link, not inside it, so a screen reader reaches both.
    <View className={`${CARD} flex-row items-center py-3 px-3 mb-2`}>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessible={!!onPress}
        accessibilityRole="link"
        accessibilityLabel={`Open ${name}'s profile`}
        className="flex-1 flex-row items-center"
      >
        <Avatar profile={person} size={44} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text
            style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}
            numberOfLines={1}
          >
            {name}
          </Text>
          <Text
            style={{ fontFamily: Fonts.mono, fontSize: 12, color: colors.textTertiary }}
            numberOfLines={1}
          >
            @{person.username}
          </Text>
        </View>
      </Pressable>
      {action}
    </View>
  );
}
