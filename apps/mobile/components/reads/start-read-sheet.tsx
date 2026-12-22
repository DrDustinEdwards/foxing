import { useCreateRead } from "@foxing/client";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Line, Problem } from "@/components/reads/lead-ui";
import { ReadFields } from "@/components/reads/read-fields";
import { Button } from "@/components/ui/button";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { NEW_READ, fieldsProblem, newReadFrom } from "@foxing/client/read-form";

/** "Start a read": one form that makes a draft, then hands its leader to the screen that leads it. */
export function StartReadSheet({
  visible,
  onClose,
  onStarted,
}: {
  visible: boolean;
  onClose: () => void;
  onStarted: (readId: string) => void;
}) {
  const create = useCreateRead();
  const resetCreate = create.reset;
  const [fields, setFields] = useState(NEW_READ);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      // oxlint-disable-next-line react/set-state-in-effect -- resets the sheet each time it opens
      setFields(NEW_READ);
      setProblem(null);
      resetCreate();
    }
  }, [visible, resetCreate]);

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
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
      header={<SheetCloseBar onClose={onClose}>Start a read</SheetCloseBar>}
      footer={
        <View style={{ gap: 8 }}>
          <Problem error={problem ?? create.error} />
          <Button
            label={create.pending ? "Starting..." : "Start the draft"}
            disabled={create.pending}
            onPress={() => void start()}
          />
        </View>
      }
    >
      <Line size={14}>
        One book, read a chapter at a time, led by you. It stays a draft that only you see until you
        publish it.
      </Line>
      <ReadFields fields={fields} onChange={setFields} />
    </SheetScaffold>
  );
}
