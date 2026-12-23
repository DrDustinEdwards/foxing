import { useState } from "react";
import { TextField } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";

/** Asked before a book is paused. */
export function PauseNoteSheet({
  onClose,
  onPause,
}: {
  onClose: () => void;
  onPause: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  return (
    <FormSheet
      title="Pause reading"
      action="Pause"
      busy={false}
      error={null}
      onClose={onClose}
      onSave={() => onPause(note.trim())}
    >
      <TextField
        label="Why are you pausing? (optional)"
        placeholder="Taking a break, life got busy…"
        tall={100}
        maxLength={280}
        value={note}
        onChangeText={setNote}
      />
    </FormSheet>
  );
}
