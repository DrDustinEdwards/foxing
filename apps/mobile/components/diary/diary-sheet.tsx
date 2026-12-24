import {
  DIARY_AUDIENCES,
  DIARY_WORDS,
  halvesFrom,
  REVIEW_MAX,
  useDiaryForm,
  type WrittenEntry,
} from "@foxing/client/diary-form";
import type { PickedBook } from "@foxing/client/read-form";
import { useState } from "react";
import { View } from "react-native";
import { HalfStarRow } from "@/components/book/rating-stars";
import { BookSearch } from "@/components/reads/book-search";
import { Check, Choice, confirmAct, FieldLabel, Line, TextField } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";
import { Title } from "@/components/ui/title";

export type SheetEntry = WrittenEntry & { book: PickedBook };

/** Logs a book the reader finds here, or edits the `entry` given. */
export function DiarySheet({ entry, onClose }: { entry?: SheetEntry; onClose: () => void }) {
  const [book, setBook] = useState<PickedBook | null>(entry?.book ?? null);
  const { fields, set, changed, error, pending, save } = useDiaryForm(entry);

  const close = () => {
    if (!changed) return onClose();
    confirmAct({
      title: "Leave without saving?",
      body: ["What you changed is not saved yet."],
      action: "Leave",
      cancelLabel: "Keep writing",
      destructive: true,
      perform: onClose,
    });
  };

  return (
    <FormSheet
      title={entry ? "Edit entry" : "Log a book"}
      action={entry ? "Save changes" : "Save entry"}
      busy={pending}
      disabled={!book}
      error={error}
      onClose={close}
      onSave={() => book && void save(book.id).then((saved) => saved && onClose())}
    >
      {book ? (
        <>
          <View style={{ gap: 4 }}>
            <Title size={28}>{book.title}</Title>
            {book.author ? <Line size={14}>{book.author}</Line> : null}
          </View>
          <View>
            <FieldLabel marginTop={0}>{DIARY_WORDS.rating}</FieldLabel>
            <HalfStarRow
              value={(fields.ratingHalf ?? 0) / 2}
              onChange={(stars) => set({ ratingHalf: halvesFrom(stars) })}
            />
          </View>
          <TextField
            label={DIARY_WORDS.review}
            tall={160}
            maxLength={REVIEW_MAX}
            placeholder={DIARY_WORDS.reviewHint}
            value={fields.review}
            onChangeText={(review) => set({ review })}
          />
          <Check
            label={DIARY_WORDS.spoilers}
            on={fields.containsSpoilers}
            onChange={(containsSpoilers) => set({ containsSpoilers })}
          />
          <View>
            <Choice
              label={DIARY_WORDS.audience}
              options={DIARY_AUDIENCES}
              value={fields.visibility}
              onChange={(visibility) => set({ visibility })}
            />
            <Line tone="dim" size={12} style={{ marginTop: 4 }}>
              {DIARY_WORDS.audienceHelp}
            </Line>
          </View>
        </>
      ) : (
        <BookSearch
          label="Find the book to log"
          help="You can log a book more than once."
          onPick={setBook}
        />
      )}
    </FormSheet>
  );
}
