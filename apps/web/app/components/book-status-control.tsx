import { useSetBookStatus } from "@foxing/client";
import { type BookRef, SHELF_LABELS, type ShelfStatus } from "@foxing/types";
import { useState } from "react";
import { Segmented } from "capsomer/react/segmented";
import { NativeSelect } from "capsomer/react/select-native";
import "capsomer/segmented.css";
import { ButtonLink } from "capsomer/react/link";
import { FormError } from "./ui";

/** The shelves the book page shows at once, in the control's shorter words. */
const EVERYDAY = new Map([
  ["want", "Want to"],
  ["reading", "Reading"],
  ["finished", "Finished"],
]);

export function BookStatusControl({
  book,
  currentStatus,
  signedIn,
  loginHref,
  segmented,
}: {
  book: BookRef;
  currentStatus: ShelfStatus | null;
  signedIn: boolean;
  loginHref: string;
  /** The book page draws the three everyday shelves as one control, and keeps the rest in the list under it. */
  segmented?: boolean;
}) {
  const setStatus = useSetBookStatus();
  const [status, setLocal] = useState<ShelfStatus | null>(currentStatus);
  const [followed, setFollowed] = useState(currentStatus);
  if (currentStatus !== followed) {
    setFollowed(currentStatus);
    setLocal(currentStatus);
  }

  if (!signedIn) {
    return <ButtonLink to={loginHref}>Sign in to track</ButtonLink>;
  }

  async function apply(next: ShelfStatus | null) {
    const before = status;
    setLocal(next);
    const ok = await setStatus.run({ bookId: book.id, status: next, book });
    if (!ok) setLocal(before);
  }

  const options = Object.entries(SHELF_LABELS).map(([value, label]) => ({
    value,
    label,
  }));
  const shown = segmented
    ? options.filter((o) => !EVERYDAY.has(o.value))
    : options;

  return (
    <div className="cap-stack fx-book-status-control-box" data-gap="3">
      {segmented ? (
        <div className="fx-seg">
          <Segmented
            legend="Shelf"
            hideLegend
            fill
            value={status ?? ""}
            onChange={(v) => void apply(v as ShelfStatus)}
            options={[...EVERYDAY].map(([value, label]) => ({
              value,
              label,
              disabled: setStatus.pending,
            }))}
          />
        </div>
      ) : null}
      <label className="cap-field">
        <span className="cap-sr-only">Reading status</span>
        <NativeSelect
          value={
            shown.some((o) => o.value === status) ? (status as string) : ""
          }
          disabled={setStatus.pending}
          onChange={(e) =>
            void apply(
              e.target.value === "remove"
                ? null
                : (e.target.value as ShelfStatus),
            )
          }
          options={[
            ...(segmented
              ? [{ value: "", label: "More shelves" }]
              : status
                ? []
                : [{ value: "", label: "Add to library" }]),
            ...shown,
            ...(status
              ? [{ value: "remove", label: "Remove from library" }]
              : []),
          ]}
        />
      </label>
      {setStatus.pending ? (
        <p className="fx-small-dim" role="status">
          Saving...
        </p>
      ) : null}
      <FormError error={setStatus.error} />
    </div>
  );
}
