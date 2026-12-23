import { useSetBookStatus } from "@foxing/client";
import { type BookRef, SHELF_LABELS, type ShelfStatus } from "@foxing/types";
import { useState } from "react";
import { NativeSelect } from "capsomer/react/select-native";
import { ButtonLink } from "capsomer/react/link";
import { FormError } from "./ui";

export function BookStatusControl({
  book,
  currentStatus,
  signedIn,
  loginHref,
}: {
  book: BookRef;
  currentStatus: ShelfStatus | null;
  signedIn: boolean;
  loginHref: string;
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

  return (
    <div className="cap-stack fx-book-status-control-box" data-gap="3">
      <label className="cap-field">
        <span className="cap-sr-only">Reading status</span>
        <NativeSelect
          value={status ?? ""}
          disabled={setStatus.pending}
          onChange={(e) =>
            void apply(e.target.value === "remove" ? null : (e.target.value as ShelfStatus))
          }
          options={[
            ...(status ? [] : [{ value: "", label: "Add to library" }]),
            ...Object.entries(SHELF_LABELS).map(([value, label]) => ({ value, label })),
            ...(status ? [{ value: "remove", label: "Remove from library" }] : []),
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
