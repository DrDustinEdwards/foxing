// A listing: the title, author and chapter list of a book Foxing holds no text for, typed by a leader so a read can follow it while
// each reader uses their own copy. It sits inside the read's form.
import { useListingDraft } from "@foxing/client/lead";
import { View } from "react-native";
import { Line, Problem, TextField } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import type { PickedBook } from "@foxing/client/read-form";

export function ListingForm({ onMade }: { onMade: (book: PickedBook) => void }) {
  const draft = useListingDraft(onMade);

  return (
    <View
      className="p-3 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
      style={{ gap: 12 }}
    >
      <Line>
        For a book Foxing does not have. Readers bring their own copy; the read follows your chapter
        list.
      </Line>
      <TextField
        label="Book title"
        maxLength={300}
        value={draft.title}
        onChangeText={draft.setTitle}
      />
      <TextField
        label="Author"
        maxLength={200}
        value={draft.author}
        onChangeText={draft.setAuthor}
      />
      <TextField
        label="Chapters"
        help="One title on each line, in the book's order."
        tall={160}
        value={draft.list}
        onChangeText={draft.setList}
      />
      <Button
        label={draft.label}
        quiet
        disabled={draft.disabled}
        onPress={() => void draft.make()}
      />
      <Problem error={draft.tooMany} />
      <Problem error={draft.error} />
    </View>
  );
}
