import { useDeleteDiaryEntry, useDiary } from "@foxing/client";
import { useRouter } from "expo-router";
import { Trash } from "phosphor-react-native";
import { Pressable, View } from "react-native";
import { PickRow } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";
import { RatingStars } from "@/components/book/rating-stars";
import { confirmAct, Line, Problem, dayText } from "@/components/ui/form-parts";
import { useColors } from "@/constants/colors";
import { bookPath } from "@/lib/book-path";

export default function Diary() {
  const colors = useColors();
  const router = useRouter();
  const diary = useDiary();
  const remove = useDeleteDiaryEntry();
  const entries = (diary.data ?? []).flatMap((e) => (e.book ? [{ ...e, book: e.book }] : []));

  return (
    <PickScreen title="Diary" query={diary}>
      <Problem error={remove.error} />
      {entries.length === 0 ? <Line size={14}>Rate or review a book to start.</Line> : null}
      {entries.map(({ book, ...e }) => (
        <View key={e.id} className="flex-row items-start">
          <View className="flex-1">
            <PickRow
              book={book}
              date={e.logDate ? dayText(e.logDate) : undefined}
              trailing={e.ratingHalf ? <RatingStars ratingHalf={e.ratingHalf} size={12} /> : null}
              note={e.review}
              onPress={() => router.push(bookPath(book))}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete the entry for ${book.title}`}
            hitSlop={8}
            className="p-2"
            onPress={() =>
              confirmAct({
                title: "Delete this entry?",
                body: [`Your diary entry for ${book.title} cannot be brought back.`],
                action: "Delete",
                cancelLabel: "Keep it",
                destructive: true,
                perform: () => remove.fire({ id: e.id }),
              })
            }
          >
            <Trash color={colors.textSecondary} size={18} />
          </Pressable>
        </View>
      ))}
    </PickScreen>
  );
}
