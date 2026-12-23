import AsyncStorage from "@react-native-async-storage/async-storage";
import { useInvitePreview } from "@foxing/client";
import { readLine } from "@foxing/client/read-words";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { Text } from "react-native";
import { PickScreen } from "@/components/book/pick-screen";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { authClient } from "@/lib/api";
import { usePriceLine } from "@/lib/store";
import { isClubRow, joinLanding, memberCount } from "@/lib/club-words";
import { PENDING_JOIN_KEY } from "@/lib/web-url";

/**
 * Where an invite link or a typed invite code lands. Signed in, it is the read's own page, or the book club's, opened with the code;
 * before that, what the read or the club is.
 */
export default function JoinRead() {
  const colors = useColors();
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code: string }>();
  const preview = useInvitePreview(code ?? "");
  const signedIn = !!authClient.useSession().data?.user;
  const linePrice = usePriceLine();
  const read = preview.data?.read;
  const club = !!preview.data && isClubRow(preview.data);

  if (preview.data && signedIn) return <Redirect href={joinLanding(preview.data, code) as never} />;

  return (
    <PickScreen title={club ? "Join a book club" : "Join a read"} loading={preview.isPending}>
      {read ? (
        <>
          <Text style={{ fontFamily: Fonts.displayBold, fontSize: 22, color: colors.textPrimary }}>
            {read.title}
          </Text>
          <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary }}>
            {club ? memberCount(read.seatsTaken) : readLine(read, linePrice(read.price))}
          </Text>
          {read.about ? (
            <Text style={{ fontFamily: Fonts.body, fontSize: 14, color: colors.textSecondary }}>
              {read.about}
            </Text>
          ) : null}
          <Button
            label="Sign in to join"
            onPress={() => {
              void AsyncStorage.setItem(PENDING_JOIN_KEY, code).catch(() => {});
              router.replace("/(auth)/login");
            }}
          />
        </>
      ) : (
        <Text style={{ fontFamily: Fonts.body, fontSize: 14, color: colors.textTertiary }}>
          This invite is no longer valid.
        </Text>
      )}
    </PickScreen>
  );
}
