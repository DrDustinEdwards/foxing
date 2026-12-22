import { MONTH_NAMES, useBotm } from "@foxing/client";
import { useRouter } from "expo-router";
import { Text } from "react-native";
import { PickRow } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export default function BookOfTheMonth() {
  const colors = useColors();
  const router = useRouter();
  const botm = useBotm();
  const entries = (botm.data ?? []).filter((e) => e.book);

  return (
    <PickScreen title="Book of the Month" loading={botm.isPending}>
      {entries.length === 0 ? (
        <Text style={{ fontFamily: Fonts.body, fontSize: 14, color: colors.textTertiary }}>
          {botm.isError ? "Could not load the pick." : "No pick yet."}
        </Text>
      ) : null}
      {entries.map((e, i) => (
        <PickRow
          key={e.id}
          book={e.book!}
          date={`${MONTH_NAMES[e.month - 1] ?? ""} ${e.year}`.trim()}
          note={i === 0 ? e.curatorNote : null}
          large={i === 0}
          onPress={() => router.push(`/book/${e.book!.slug}` as never)}
        />
      ))}
    </PickScreen>
  );
}
