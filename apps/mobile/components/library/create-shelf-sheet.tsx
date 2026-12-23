import { useCreateShelf } from "@foxing/client";
import type * as W from "@foxing/types";
import { useState } from "react";
import { TextField } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";

export function CreateShelfSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (shelf: W.Shelf) => void;
}) {
  const [name, setName] = useState("");
  const create = useCreateShelf();
  return (
    <FormSheet
      title="New shelf"
      action="Create"
      busy={create.pending}
      disabled={!name.trim()}
      error={create.error}
      onClose={onClose}
      onSave={() =>
        void create.run({ name: name.trim() }).then((made) => made && onCreated(made.shelf))
      }
    >
      <TextField label="Name" maxLength={40} autoFocus value={name} onChangeText={setName} />
    </FormSheet>
  );
}
