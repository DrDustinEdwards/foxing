import type { ListInput } from "@foxing/client";
import { useState } from "react";
import { FormSheet } from "@/components/ui/form-sheet";
import { TextField } from "@/components/ui/form-parts";
import { VisibilityToggle } from "@/components/ui/visibility-toggle";

/** A reading list's title, description, and who sees it, for a new list or one being changed. The limits are the server's. */
export function ListSheet({
  list,
  write,
  onSave,
  onClose,
}: {
  list?: ListInput;
  write: { pending: boolean; error: string | null };
  onSave: (input: ListInput) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(list?.title ?? "");
  const [description, setDescription] = useState(list?.description ?? "");
  const [isPublic, setIsPublic] = useState(list?.isPublic ?? false);
  return (
    <FormSheet
      title={list ? "Edit list" : "New list"}
      action={list ? "Save" : "Create"}
      busy={write.pending}
      disabled={!title.trim()}
      error={write.error}
      onClose={onClose}
      onSave={() =>
        onSave({ title: title.trim(), description: description.trim() || null, isPublic })
      }
    >
      <TextField label="Title" value={title} onChangeText={setTitle} maxLength={200} />
      <TextField
        label="Description (optional)"
        tall={80}
        value={description}
        onChangeText={setDescription}
        maxLength={4000}
      />
      <VisibilityToggle
        isPublic={isPublic}
        onToggle={() => setIsPublic(!isPublic)}
        publicLabel="Public list"
      />
    </FormSheet>
  );
}
