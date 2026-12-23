import { MONTH_NAMES, usePickClub } from "@foxing/client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Text } from "react-native";
import { PickRow } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export default function PickClub() {
  const colors = useColors();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const club = usePickClub(slug);
  const picks = (club.data?.picks ?? []).filter((p) => p.book);

  return (
    <PickScreen
      title={club.data?.shortName ?? "Picks"}
      query={club}
      notFound="These picks are not here."
    >
      {club.data?.description ? (
        <Text style={{ fontFamily: Fonts.body, fontSize: 14, color: colors.textSecondary }}>
          {club.data.description}
        </Text>
      ) : null}
      {picks.map((p) => (
        <PickRow
          key={p.id}
          book={p.book!}
          date={
            p.pickYear
              ? `${p.pickMonth ? `${MONTH_NAMES[p.pickMonth - 1]} ` : ""}${p.pickYear}`
              : undefined
          }
          note={p.curatorQuote ? `“${p.curatorQuote}”` : null}
          onPress={() => router.push(`/book/${p.book!.slug}`)}
        />
      ))}
    </PickScreen>
  );
}
