// A listing: the title, author and chapter list of a book Foxing holds no text for, typed by a leader so a read can follow it while
// each reader uses their own copy. It sits inside the read's form, so it is fields and a button, not a form of its own.
import { useListingDraft } from "@foxing/client/lead";
import type { BookRef } from "@foxing/types";
import { FormError } from "../ui";
import { Field, INPUT } from "../form-fields";

export function ListingForm({ onMade }: { onMade: (book: BookRef) => void }) {
  const draft = useListingDraft(onMade);

  // Enter in one of these boxes would send the read's own form.
  const onEnter = (act: (() => unknown) | null | false) => (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (act) void act();
  };
  const make = onEnter(!draft.disabled && draft.make);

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
          onKeyDown={make}
          className={INPUT}
        />
      </Field>
      <Field id="listingAuthor" label="Author">
        <input
          id="listingAuthor"
          maxLength={200}
          value={draft.author}
          onChange={(e) => draft.setAuthor(e.target.value)}
          onKeyDown={make}
          className={INPUT}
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
          className={INPUT}
        />
      </Field>
      <fieldset className="cap-stack" data-gap="3">
        <legend className="block fx-field-label">Or split the book by pages</legend>
        <div className="cap-cluster" data-gap="4" data-align="end">
          <Field id="listingPages" label="Pages in the book">
            <input
              id="listingPages"
              type="number"
              min={1}
              max={20000}
              inputMode="numeric"
              value={draft.pages}
              onChange={(e) => draft.setPages(e.target.value)}
              onKeyDown={onEnter(draft.split)}
              className="cap-input py-2"
            />
          </Field>
          <Field id="listingParts" label="Parts to read it in">
            <input
              id="listingParts"
              type="number"
              min={1}
              max={400}
              inputMode="numeric"
              value={draft.parts}
              onChange={(e) => draft.setParts(e.target.value)}
              onKeyDown={onEnter(draft.split)}
              className="cap-input py-2"
            />
          </Field>
          <button
            type="button"
            className="cap-btn"
            disabled={!draft.split}
            onClick={() => draft.split?.()}
          >
            Split by pages
          </button>
        </div>
      </fieldset>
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
