import type * as W from "@foxing/types";
import type { ReactNode } from "react";
import { View, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Avatar } from "@/components/ui/avatar";
import { Title } from "@/components/ui/title";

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
    <View style={{ marginTop: 12, marginBottom: 20, gap: 12 }}>
      <View className="flex-row items-center" style={{ gap: 16 }}>
        <Avatar profile={profile} size={88} />
        <View style={{ flex: 1, gap: 4 }}>
          <Title size={44}>{profile.displayName ?? profile.username}</Title>
          <Text style={{ fontFamily: Fonts.ui, fontSize: 16, color: colors.textSecondary }}>
            @{profile.username}
          </Text>
        </View>
      </View>
      {profile.bio ? (
        <Text
          style={{
            fontFamily: Fonts.ui,
            fontSize: 16,
            color: colors.textSecondary,
            lineHeight: 23,
          }}
        >
          {profile.bio}
        </Text>
      ) : null}

      {children}
    </View>
  );
}
