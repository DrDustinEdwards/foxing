import { REPORT_REASONS, useBlock, useReport } from "@foxing/client";
import type { ReportReason, ReportTarget } from "@foxing/types";
import { useState } from "react";
import { Text, View } from "react-native";
import { FieldLabel, Problem, TextField } from "@/components/ui/form-parts";
import { Pill } from "@/components/ui/pill";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Button } from "@/components/ui/button";
import { personName } from "@foxing/client/read-words";

export interface Writer {
  id: string;
  username?: string | null;
  displayName: string | null;
}

type Step = "report" | "block" | "sent";

/** Report a piece of writing, or block the person who wrote it. Without a person (an AI answer) there is nothing to block. */
export function ReportSheet({
  visible,
  person,
  targetType,
  targetId,
  onClose,
  onBlocked,
}: {
  visible: boolean;
  person?: Writer;
  targetType: ReportTarget;
  targetId: string;
  onClose: () => void;
  onBlocked?: () => void;
}) {
  const colors = useColors();
  const [step, setStep] = useState<Step>("report");
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const report = useReport();
  const block = useBlock();
  const name = personName(person, "this reader");
  const pending = report.pending || block.pending;
  const error = step === "block" ? block.error : report.error;
  const body = { fontFamily: Fonts.body, fontSize: 15, color: colors.textPrimary, lineHeight: 22 };

  const close = () => {
    if (pending) return;
    report.reset();
    block.reset();
    setStep("report");
    setReason(null);
    setNote("");
    onClose();
  };

  async function submit() {
    if (step === "sent") {
      close();
    } else if (step === "block") {
      if (person && (await block.run({ userId: person.id, on: true }))) {
        close();
        onBlocked?.();
      }
    } else if (
      reason &&
      (await report.run({ targetType, targetId, reason, note: note.trim() || undefined }))
    ) {
      setStep("sent");
    }
  }

  return (
    <SheetScaffold
      visible={visible}
      onClose={close}
      variant="bottom"
      title={step === "block" ? `Block ${name}` : "Report"}
      contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
    >
      {step === "block" ? (
        <Text style={body}>Block {name}? You will not see what they write.</Text>
      ) : step === "sent" ? (
        <Text style={body} accessibilityLiveRegion="polite">
          Thanks. We will look at it.
        </Text>
      ) : (
        <>
          <FieldLabel marginTop={4}>What is wrong?</FieldLabel>
          <View className="flex-row flex-wrap" style={{ gap: 8 }}>
            {REPORT_REASONS.map((r) => (
              <Pill
                key={r.value}
                label={r.label}
                active={reason === r.value}
                onPress={() => setReason(r.value)}
              />
            ))}
          </View>
          <TextField
            label="Add a note (optional)"
            tall={72}
            value={note}
            onChangeText={setNote}
            maxLength={500}
          />
        </>
      )}
      <Problem error={error} />
      <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
        <Button
          label={step === "block" ? "Block" : step === "sent" ? "Done" : "Send report"}
          destructive={step === "block"}
          disabled={pending || (step === "report" && !reason)}
          onPress={() => void submit()}
        />
        {step === "block" ? (
          <Button quiet label="Cancel" disabled={pending} onPress={() => setStep("report")} />
        ) : person ? (
          <Button
            quiet
            label={`Block ${name}`}
            disabled={pending}
            onPress={() => setStep("block")}
          />
        ) : null}
      </View>
    </SheetScaffold>
  );
}
