import { useCreateRead } from "@foxing/client";
import { useState } from "react";
import { Line } from "@/components/ui/form-parts";
import { ReadFields } from "@/components/reads/read-fields";

import { NEW_READ, fieldsProblem, newReadFrom } from "@foxing/client/read-form";
import { FormSheet } from "@/components/ui/form-sheet";

/** "Start a read": one form that makes a draft, then hands its leader to the screen that leads it. */
export function StartReadSheet({
  onClose,
  onStarted,
}: {
  onClose: () => void;
  onStarted: (readId: string) => void;
}) {
  const create = useCreateRead();
  const [fields, setFields] = useState(NEW_READ);
  const [problem, setProblem] = useState<string | null>(null);

  async function start() {
    const wrong = fieldsProblem(fields);
    setProblem(wrong);
    if (wrong) return;
    // The read keeps its leader's zone: chapters open by that clock.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const made = await create.run(newReadFrom(fields, zone));
    if (made) onStarted(made.read.id);
  }

  return (
    <FormSheet
      title="Start a read"
      action="Start the draft"
      busy={create.pending}
      error={problem ?? create.error}
      onClose={onClose}
      onSave={() => void start()}
    >
      <Line size={14}>
        One book, read a chapter at a time, led by you. It stays a draft that only you see until you
        publish it.
      </Line>
      <ReadFields fields={fields} onChange={setFields} />
    </FormSheet>
  );
}
