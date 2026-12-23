import { useDeleteDiaryEntry, useDiary } from "@foxing/client";
import { opensInReader } from "@foxing/client/read-words";
import { useRouter } from "expo-router";
import { Alert, Text } from "react-native";
import { PickRow } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";
import { RatingStars } from "@/components/book/rating-stars";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export default function Diary() {
  const colors = useColors();
  const router = useRouter();
  const diary = useDiary();
  const remove = useDeleteDiaryEntry();
  const entries = (diary.data ?? []).filter((e) => e.book);

  const confirmDelete = (id: string, title: string) =>
    Alert.alert("Delete this entry?", title, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void remove.run({ id }) },
    ]);

  return (
    <PickScreen title="Diary" loading={diary.isPending}>
      {entries.length === 0 ? (
        <Text style={{ fontFamily: Fonts.body, fontSize: 14, color: colors.textTertiary }}>
          {diary.isError ? "Could not load your diary." : "Rate or review a book to start."}
        </Text>
      ) : null}
      {entries.map((e) => (
        <PickRow
          key={e.id}
          book={e.book!}
          date={
            e.logDate
              ? new Date(e.logDate).toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })
              : undefined
          }
          trailing={e.ratingHalf ? <RatingStars ratingHalf={e.ratingHalf} size={12} /> : null}
          note={e.review}
          onPress={() => {
            const { id, slug } = e.book!;
            router.push((opensInReader(slug) ? `/reader/${id}` : `/book/${slug}`) as never);
          }}
          onLongPress={() => confirmDelete(e.id, e.book!.title)}
        />
      ))}
    </PickScreen>
  );
}
