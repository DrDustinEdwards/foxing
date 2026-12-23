import { useRemoveListBook } from "@foxing/client";
import { FormError } from "~/components/ui";

export function RemoveBookButton({
  listId,
  bookId,
  title,
}: {
  listId: string;
  bookId: string;
  title: string;
}) {
  const { fire, error, pending } = useRemoveListBook();

  return (
    <div className="items-end fx-remove-book-button-label">
      <button
        type="button"
        onClick={() => fire({ listId, bookId })}
        disabled={pending}
        className="fx-ui-small fx-remove-book-button-btn"
      >
        Remove<span className="cap-sr-only"> {title}</span>
      </button>
      <FormError error={error} />
    </div>
  );
}
