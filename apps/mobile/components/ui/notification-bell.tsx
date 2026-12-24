import { useNotifications } from "@foxing/client";
import { useRouter } from "expo-router";
import { Bell } from "phosphor-react-native";
import { Pressable, Text, View } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** The bell at the top of a tab, with the count of unread notifications. */
export function NotificationBell() {
  const colors = useColors();
  const router = useRouter();
  const unread = useNotifications().data?.unread ?? 0;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push("/notifications")}
      hitSlop={10}
      accessibilityLabel={
        unread > 0 ? `Notifications, ${unread.toLocaleString()} unread` : "Notifications"
      }
      style={{ padding: 4 }}
    >
      <Bell color={colors.textPrimary} size={22} weight="regular" />
      {unread > 0 ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            minWidth: 16,
            height: 16,
            borderRadius: 8,
            backgroundColor: colors.brandUi,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: 4,
          }}
        >
          <Text
            maxFontSizeMultiplier={1.3}
            style={{
              fontFamily: Fonts.uiMedium,
              fontSize: 9,
              color: colors.textOnBrand,
            }}
          >
            {unread > 99 ? "99+" : unread}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
