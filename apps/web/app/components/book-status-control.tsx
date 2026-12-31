import { useSetBookStatus } from "@foxing/client";
import { type BookRef, SHELF_LABELS, type ShelfStatus } from "@foxing/types";
import { useRef, useState } from "react";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { Segmented } from "capsomer/react/segmented";
import { NativeSelect } from "capsomer/react/select-native";
import "capsomer/segmented.css";
import { ButtonLink } from "capsomer/react/link";
import { FormError, Status } from "./ui";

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
  upload,
}: {
  book: BookRef;
  currentStatus: ShelfStatus | null;
  signedIn: boolean;
  loginHref: string;
  /** The book page draws the three everyday shelves as one control, and keeps the rest in the list under it. */
  segmented?: boolean;
  /** A reader's own upload only leaves by removing the upload, so the shelves offer no way out of the library. */
  upload?: boolean;
}) {
  const setStatus = useSetBookStatus();
  const [status, setLocal] = useState<ShelfStatus | null>(currentStatus);
  const [followed, setFollowed] = useState(currentStatus);
  const chosen = useRef<{ status: ShelfStatus | null } | null>(null);
  const writing = useRef(false);
  const removing = useConfirmAction<true>();
  if (currentStatus !== followed) {
    setFollowed(currentStatus);
    setLocal(currentStatus);
  }

  if (!signedIn) {
    return <ButtonLink to={loginHref}>Sign in to track</ButtonLink>;
  }

  // One write at a time, and the last choice made during it is the next. The controls are never disabled, which would
  // take the focus from the one just used.
  async function apply(choice: ShelfStatus | null) {
    setLocal(choice);
    chosen.current = { status: choice };
    if (writing.current) return;
    writing.current = true;
    let saved = status;
    while (chosen.current) {
      const next: ShelfStatus | null = chosen.current.status;
      chosen.current = null;
      if (await setStatus.run({ bookId: book.id, status: next, book })) saved = next;
      else if (!chosen.current) setLocal(saved);
    }
    writing.current = false;
  }

  const options = Object.entries(SHELF_LABELS).map(([value, label]) => ({
    value,
    label,
  }));
  const shown = segmented ? options.filter((o) => !EVERYDAY.has(o.value)) : options;

  return (
    <div className="cap-stack fx-full" data-gap="3">
      {segmented ? (
        <div className="fx-seg">
          <Segmented
            legend="Shelf"
            hideLegend
            fill
            value={status ?? ""}
            onChange={(v) => void apply(v as ShelfStatus)}
            options={[...EVERYDAY].map(([value, label]) => ({ value, label }))}
          />
        </div>
      ) : null}
      <label className="cap-field">
        <span className="cap-sr-only">Reading status</span>
        <NativeSelect
          value={shown.some((o) => o.value === status) ? (status as string) : ""}
          onChange={(e) => {
            if (e.target.value !== "remove") void apply(e.target.value as ShelfStatus);
            // Only a book they have opened has anything to lose.
            else if (status === "want") void apply(null);
            else removing.ask(true, e.currentTarget);
          }}
          options={[
            ...(segmented
              ? [{ value: "", label: "More shelves", disabled: true }]
              : status
                ? []
                : [{ value: "", label: "Add to library", disabled: true }]),
            ...shown,
            ...(status && !upload ? [{ value: "remove", label: "Remove from library" }] : []),
          ]}
        />
      </label>
      <Status>{setStatus.pending ? "Saving..." : null}</Status>
      <FormError error={setStatus.error} />
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <ConfirmDialog
        open={removing.subject !== null}
        title={`Remove ${book.title} from your library?`}
        body={["Foxing forgets when you read it.", "Your notes, stars, and diary stay."]}
        action="Remove"
        cancelLabel="Keep it"
        perform={() => apply(null)}
        {...removing.props}
      />
    </div>
  );
}
