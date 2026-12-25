import { useCreateThread } from "@foxing/client";
import { useState } from "react";
import { View } from "react-native";
import { Check, TextField, WRITING_MAX } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";
import { SPOILER_SWITCH } from "@/components/ui/spoiler-gate";

export function NewThreadSheet({
  readId,
  leads,
  onClose,
  onPosted,
}: {
  readId: string;
  /** The people leading may announce it, which tells everyone here. */
  leads?: boolean;
  onClose: () => void;
  onPosted: (threadId: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [opening, setOpening] = useState("");
  const [hasSpoilers, setHasSpoilers] = useState(false);
  const [announce, setAnnounce] = useState(false);
  const { run, pending, error } = useCreateThread();

  async function post() {
    const res = await run({
      readId,
      title: title.trim(),
      body: opening.trim() || undefined,
      hasSpoilers,
      type: announce ? "announcement" : undefined,
    });
    if (res) onPosted(res.thread.id);
  }

  return (
    <FormSheet
      title="New thread"
      action="Post"
      busy={pending}
      disabled={!title.trim()}
      error={error}
      onClose={onClose}
      onSave={() => void post()}
    >
      <TextField
        label="Title"
        value={title}
        onChangeText={setTitle}
        placeholder="What do you want to discuss?"
        autoCorrect
        maxLength={120}
      />
      <TextField
        label="Opening post (optional)"
        tall={160}
        value={opening}
        onChangeText={setOpening}
        placeholder="Set the scene for the discussion…"
        maxLength={WRITING_MAX}
      />
      <View>
        <Check label={SPOILER_SWITCH} on={hasSpoilers} onChange={setHasSpoilers} />
        {leads ? (
          <Check label="Announce it: everyone here is told" on={announce} onChange={setAnnounce} />
        ) : null}
      </View>
    </FormSheet>
  );
}
