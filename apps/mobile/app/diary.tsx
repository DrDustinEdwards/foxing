import { useDeleteDiaryEntry, useDiary, VISIBILITY_LABELS } from "@foxing/client";
import { HELD_WORDS } from "@foxing/client/held-words";
import { useRouter } from "expo-router";
import { PencilSimple, Trash } from "phosphor-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { PickRow } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";
import { RatingStars } from "@/components/book/rating-stars";
import { DiarySheet, type SheetEntry } from "@/components/diary/diary-sheet";
import { Button } from "@/components/ui/button";
import { confirmAct, Line, Problem, dayText } from "@/components/ui/form-parts";
import { useColors } from "@/constants/colors";
import { bookPath } from "@/lib/book-path";

export default function Diary() {
  const colors = useColors();
  const router = useRouter();
  const diary = useDiary();
  const remove = useDeleteDiaryEntry();
  /** The entry being edited, or a new one. */
  const [writing, setWriting] = useState<SheetEntry | "new" | null>(null);
  const entries = (diary.data ?? []).flatMap((e) => (e.book ? [{ ...e, book: e.book }] : []));

  return (
    <PickScreen title="Diary" query={diary}>
      <Button label="New entry" onPress={() => setWriting("new")} />
      <Problem error={remove.error} />
      {entries.length === 0 ? <Line size={14}>No diary entries yet.</Line> : null}
      {entries.map(({ book, ...e }) => (
        <View key={e.id} className="flex-row items-start">
          <View className="flex-1">
            <PickRow
              book={book}
              date={[e.logDate && dayText(e.logDate), VISIBILITY_LABELS[e.visibility]]
                .filter(Boolean)
                .join(" · ")}
              trailing={e.ratingHalf ? <RatingStars ratingHalf={e.ratingHalf} size={12} /> : null}
              note={e.review}
              onPress={() => router.push(bookPath(book))}
            />
            {e.held ? <Line tone="dim">{HELD_WORDS}</Line> : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Edit the entry for ${book.title}`}
            className="items-center justify-center"
            style={{ width: 44, height: 44 }}
            onPress={() => setWriting({ ...e, book })}
          >
            <PencilSimple color={colors.textSecondary} size={18} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete the entry for ${book.title}`}
            className="items-center justify-center"
            style={{ width: 44, height: 44 }}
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
      {writing ? (
        <DiarySheet
          entry={writing === "new" ? undefined : writing}
          onClose={() => setWriting(null)}
        />
      ) : null}
    </PickScreen>
  );
}
