import {
  DIARY_AUDIENCES,
  DIARY_WORDS,
  halvesFrom,
  REVIEW_MAX,
  useDiaryForm,
  type WrittenEntry,
} from "@foxing/client/diary-form";
import type { Visibility } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";
import { RatingInput } from "capsomer/react/rating";
import "capsomer/rating.css";
import { useNavigate } from "react-router";
import { FormError } from "~/components/ui";
import { useHydrated } from "capsomer/react/hooks";

/** Logs a book, or edits the `entry` given. */
export function DiaryForm({
  entry,
  bookId,
  bookTitle,
}: {
  entry?: WrittenEntry;
  bookId: string;
  bookTitle: string;
}) {
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const { fields, set, error, pending, save } = useDiaryForm(entry);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await save(bookId)) void navigate("/diary", { replace: true });
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="cap-stack" data-gap="6">
      <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
        {entry ? "Editing your entry for" : "Logging"}{" "}
        <span className="cap-text" data-tone="ink" data-weight="strong">
          {bookTitle}
        </span>
      </p>

      <RatingInput
        name="ratingHalf"
        label={DIARY_WORDS.rating}
        value={(fields.ratingHalf ?? 0) / 2}
        onChange={(stars) => set({ ratingHalf: halvesFrom(stars) })}
      />

      <label className="cap-stack" data-gap="3">
        <span className="group-label">{DIARY_WORDS.review}</span>
        <textarea
          value={fields.review}
          onChange={(e) => set({ review: e.target.value })}
          maxLength={REVIEW_MAX}
          rows={7}
          placeholder={DIARY_WORDS.reviewHint}
          className="cap-input py-2"
        />
      </label>

      <label
        className="cap-text cap-cluster"
        data-size="small"
        data-tone="muted"
        data-face="ui"
        data-gap="3"
      >
        <input
          type="checkbox"
          checked={fields.containsSpoilers}
          onChange={(e) => set({ containsSpoilers: e.target.checked })}
        />
        {DIARY_WORDS.spoilers}
      </label>

      <label className="cap-stack" data-gap="3">
        <span className="group-label">{DIARY_WORDS.audience}</span>
        <NativeSelect
          value={fields.visibility}
          onChange={(e) => set({ visibility: e.target.value as Visibility })}
          options={DIARY_AUDIENCES}
        />
        <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {DIARY_WORDS.audienceHelp}
        </span>
      </label>

      <FormError error={error} />

      <div className="cap-cluster" data-gap="4">
        <button
          type="submit"
          disabled={pending || !hydrated}
          className="cap-btn"
          data-variant="primary"
        >
          {pending ? "Saving..." : entry ? "Save changes" : "Save entry"}
        </button>
        <button
          type="button"
          onClick={() => void navigate("/diary")}
          className="fx-ui-muted fx-diary-form-btn"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
