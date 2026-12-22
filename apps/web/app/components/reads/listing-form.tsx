// A listing: the title, author and chapter list of a book Foxing holds no text for, typed by a leader so a read can follow it while
// each reader uses their own copy. It sits inside the read's form, so it is fields and a button, not a form of its own.
import { useListingDraft } from "@foxing/client/lead";
import type { BookRef } from "@foxing/types";
import { FormError } from "../ui";
import { Field } from "./read-fields";

export function ListingForm({ onMade }: { onMade: (book: BookRef) => void }) {
  const draft = useListingDraft(onMade);

  return (
    <div className="cap-card cap-stack" data-gap="4">
      <p className="cap-text" data-size="small" data-tone="muted">
        For a book Foxing does not have. Readers bring their own copy; the read follows your chapter
        list.
      </p>
      <Field id="listingTitle" label="Book title">
        <input
          id="listingTitle"
          maxLength={300}
          value={draft.title}
          onChange={(e) => draft.setTitle(e.target.value)}
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <Field id="listingAuthor" label="Author">
        <input
          id="listingAuthor"
          maxLength={200}
          value={draft.author}
          onChange={(e) => draft.setAuthor(e.target.value)}
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <Field
        id="listingChapters"
        label="Chapters"
        help="One title on each line, in the book's order."
      >
        <textarea
          id="listingChapters"
          rows={8}
          value={draft.list}
          onChange={(e) => draft.setList(e.target.value)}
          aria-describedby="listingChapters-help"
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <div>
        <button
          type="button"
          className="cap-btn"
          disabled={draft.disabled}
          onClick={() => void draft.make()}
        >
          {draft.label}
        </button>
      </div>
      <FormError error={draft.tooMany} />
      <FormError error={draft.error} />
    </div>
  );
}
