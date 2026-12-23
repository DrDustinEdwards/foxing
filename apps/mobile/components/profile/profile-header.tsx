import type * as W from "@foxing/types";
import type { ReactNode } from "react";
import { View, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Avatar } from "@/components/ui/avatar";

/** Who a profile is; `children` are what the viewer can do about it. */
export function ProfileHeader({
  profile,
  children,
}: {
  profile: Pick<W.PublicProfile, "username" | "displayName" | "avatarUrl"> & {
    bio?: string | null;
  };
  children?: ReactNode;
}) {
  const colors = useColors();
  return (
    <View className="items-center mt-2 mb-6">
      <Avatar profile={profile} size={80} />
      <Text
        accessibilityRole="header"
        style={{
          fontFamily: Fonts.displayBold,
          fontSize: 22,
          color: colors.textPrimary,
          marginTop: 14,
        }}
      >
        {profile.displayName ?? profile.username}
      </Text>
      <Text
        style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textTertiary, marginTop: 2 }}
      >
        @{profile.username}
      </Text>
      {profile.bio ? (
        <Text
          style={{
            fontFamily: Fonts.body,
            fontSize: 14,
            color: colors.textSecondary,
            marginTop: 10,
            textAlign: "center",
            lineHeight: 20,
            paddingHorizontal: 16,
          }}
        >
          {profile.bio}
        </Text>
      ) : null}

      {children}
    </View>
  );
}
