import { useState } from "react";
import { View } from "react-native";
import { useCreateDiaryEntry } from "@foxing/client";
import { HalfStarRow } from "@/components/book/rating-stars";
import { Check, confirmAct, FieldLabel, TextField } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";
import { SPOILER_SWITCH } from "@/components/ui/spoiler-gate";

/** How the book was, asked once it is finished. `onClose` is told the rating saved, in half stars, if one was. */
export function FinishReviewSheet({
  bookId,
  bookTitle,
  onClose,
}: {
  bookId: string;
  bookTitle: string;
  onClose: (ratingHalf: number | null) => void;
}) {
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState("");
  // Private until the reader chooses to share the review.
  const [isPublic, setIsPublic] = useState(false);
  const [containsSpoilers, setContainsSpoilers] = useState(false);
  const diary = useCreateDiaryEntry();
  const text = review.trim();
  const said = rating > 0 || text !== "";
  const ratingHalf = rating === 0 ? null : rating * 2;

  const close = () => {
    if (!said) return onClose(null);
    confirmAct({
      title: "Leave without saving?",
      body: ["Your rating and review are not saved yet."],
      action: "Leave",
      cancelLabel: "Keep writing",
      destructive: true,
      perform: () => onClose(null),
    });
  };

  return (
    <FormSheet
      title={`How was ${bookTitle}?`}
      action="Save"
      busy={diary.pending}
      disabled={!said}
      error={diary.error}
      onClose={close}
      onSave={() =>
        void diary
          .run({
            bookId,
            ratingHalf,
            review: text || null,
            visibility: isPublic ? "public" : "private",
            containsSpoilers: isPublic && containsSpoilers,
          })
          .then((saved) => saved && onClose(ratingHalf))
      }
    >
      <View>
        <FieldLabel marginTop={0}>Your rating</FieldLabel>
        <HalfStarRow value={rating} onChange={setRating} />
      </View>
      <TextField
        label="Your review"
        tall={160}
        maxLength={20_000}
        placeholder="A line or two, or as much as you like…"
        value={review}
        onChangeText={setReview}
      />
      <View>
        <Check label="Public on my profile" on={isPublic} onChange={setIsPublic} />
        {isPublic ? (
          <Check label={SPOILER_SWITCH} on={containsSpoilers} onChange={setContainsSpoilers} />
        ) : null}
      </View>
    </FormSheet>
  );
}
