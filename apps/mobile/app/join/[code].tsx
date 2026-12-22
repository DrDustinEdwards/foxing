import AsyncStorage from "@react-native-async-storage/async-storage";
import { useInvitePreview, useJoinByCode } from "@foxing/client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, Text } from "react-native";
import { PickScreen } from "@/components/book/pick-screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { authClient } from "@/lib/api";
import { PENDING_JOIN_KEY } from "@/lib/web-url";

/** Where an invite link or a typed invite code lands: the club it opens and one button to join. */
export default function JoinClub() {
  const colors = useColors();
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code: string }>();
  const preview = useInvitePreview(code ?? "");
  const join = useJoinByCode();
  const signedIn = !!authClient.useSession().data?.user;
  const club = preview.data?.club;

  const onJoin = async () => {
    if (!signedIn) {
      await AsyncStorage.setItem(PENDING_JOIN_KEY, code).catch(() => {});
      router.replace("/(auth)/login");
      return;
    }
    const joined = await join.run({ code });
    if (joined) router.replace(`/clubs/${joined.club.id}` as never);
  };

  return (
    <PickScreen title="Join a club" loading={preview.isPending}>
      {club ? (
        <>
          <Text style={{ fontFamily: Fonts.displayBold, fontSize: 22, color: colors.textPrimary }}>
            {club.name}
          </Text>
          <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary }}>
            {preview.data?.memberCount} {preview.data?.memberCount === 1 ? "member" : "members"}
          </Text>
          {club.description ? (
            <Text style={{ fontFamily: Fonts.body, fontSize: 14, color: colors.textSecondary }}>
              {club.description}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={join.pending}
            onPress={() => void onJoin()}
            className="items-center px-4 py-3 rounded-full"
            style={{ backgroundColor: colors.brandUi }}
          >
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textOnBrand }}>
              {join.pending ? "…" : club.memberApproval ? "Ask to join" : "Join"}
            </Text>
          </Pressable>
          {join.error ? (
            <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary }}>
              {join.error}
            </Text>
          ) : null}
        </>
      ) : (
        <Text style={{ fontFamily: Fonts.body, fontSize: 14, color: colors.textTertiary }}>
          This invite is no longer valid.
        </Text>
      )}
    </PickScreen>
  );
}
