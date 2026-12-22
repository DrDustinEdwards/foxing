// A listing: the title, author and chapter list of a book Foxing holds no text for, typed by a leader so a read can follow it while
// each reader uses their own copy. It sits inside the read's form.
import { useCreateListing } from "@foxing/client";
import { useState } from "react";
import { View } from "react-native";
import { Line, Problem, TextField } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import type { PickedBook } from "@/lib/read-form";

export function ListingForm({ onMade }: { onMade: (book: PickedBook) => void }) {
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
    <View
      className="p-3 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
      style={{ gap: 12 }}
    >
      <Line>
        For a book Foxing does not have. Readers bring their own copy; the read follows your chapter
        list.
      </Line>
      <TextField label="Book title" maxLength={300} value={title} onChangeText={setTitle} />
      <TextField label="Author" maxLength={200} value={author} onChangeText={setAuthor} />
      <TextField
        label="Chapters"
        help="One title on each line, in the book's order."
        tall={160}
        value={list}
        onChangeText={setList}
      />
      <Button
        label={create.pending ? "Adding..." : `Add the book with ${chapters.length} chapters`}
        quiet
        disabled={
          create.pending ||
          !title.trim() ||
          !author.trim() ||
          chapters.length === 0 ||
          chapters.length > 400
        }
        onPress={() => void make()}
      />
      {chapters.length > 400 ? <Problem error="A read takes 400 chapters at most." /> : null}
      <Problem error={create.error} />
    </View>
  );
}
