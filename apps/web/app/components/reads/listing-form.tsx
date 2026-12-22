// A listing: the title, author and chapter list of a book Foxing holds no text for, typed by a leader so a read can follow it while
// each reader uses their own copy. It sits inside the read's form, so it is fields and a button, not a form of its own.
import { useCreateListing } from "@foxing/client";
import type { BookRef } from "@foxing/types";
import { useState } from "react";
import { FormError } from "../ui";
import { Field } from "./read-fields";

export function ListingForm({ onMade }: { onMade: (book: BookRef) => void }) {
  const create = useCreateListing();
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [list, setList] = useState("");
  const chapters = list
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ title: line }));

  async function make() {
    const made = await create.run({ title: title.trim(), author: author.trim(), chapters });
    if (made) onMade(made.book);
  }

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
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <Field id="listingAuthor" label="Author">
        <input
          id="listingAuthor"
          maxLength={200}
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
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
          value={list}
          onChange={(e) => setList(e.target.value)}
          aria-describedby="listingChapters-help"
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <div>
        <button
          type="button"
          className="cap-btn"
          disabled={
            create.pending ||
            !title.trim() ||
            !author.trim() ||
            chapters.length === 0 ||
            chapters.length > 400
          }
          onClick={() => void make()}
        >
          {create.pending ? "Adding..." : `Add the book with ${chapters.length} chapters`}
        </button>
      </div>
      {chapters.length > 400 ? <FormError error="A read takes 400 chapters at most." /> : null}
      <FormError error={create.error} />
    </div>
  );
}
