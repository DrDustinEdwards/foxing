import { REPORT_REASONS, useBlock, useReport } from "@foxing/client";
import type { ReportReason, ReportTarget } from "@foxing/types";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { FieldLabel, SheetError, inputStyle } from "@/components/ui/form-field";
import { Pill } from "@/components/ui/pill";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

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
  const [reason, setReason] = useState<ReportReason>("spam");
  const [note, setNote] = useState("");
  const report = useReport();
  const block = useBlock();
  const name = person?.displayName ?? person?.username ?? "this reader";
  const pending = report.pending || block.pending;
  const error = step === "block" ? block.error : report.error;
  const body = { fontFamily: Fonts.body, fontSize: 15, color: colors.textPrimary, lineHeight: 22 };

  const close = () => {
    if (pending) return;
    report.reset();
    block.reset();
    setStep("report");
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
    } else if (await report.run({ targetType, targetId, reason, note: note.trim() || undefined })) {
      setStep("sent");
    }
  }

  const button = (label: string, onPress: () => void, fill?: string) => (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={pending}
      className="px-5 py-2 rounded-full border"
      style={{
        backgroundColor: fill ?? colors.bgSurface,
        borderColor: fill ?? colors.borderInteractive,
        opacity: pending ? 0.7 : 1,
      }}
    >
      <Text
        style={{
          fontFamily: Fonts.uiMedium,
          fontSize: 14,
          color: fill ? colors.textOnBrand : colors.textPrimary,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <SheetScaffold
      visible={visible}
      onClose={close}
      variant="bottom"
      title={step === "block" ? `Block ${name}` : "Report"}
      accessibilityLabel={step === "block" ? `Block ${name}` : "Report"}
      closeLabel="Close"
      contentContainerStyle={{ paddingHorizontal: 20 }}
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
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={500}
            multiline
            placeholder="Add a note (optional)"
            accessibilityLabel="Add a note (optional)"
            placeholderTextColor={colors.textTertiary}
            style={{
              ...inputStyle(colors),
              height: 72,
              marginTop: 12,
              textAlignVertical: "top",
            }}
          />
        </>
      )}
      {error ? <SheetError message={error} /> : null}
      <View className="flex-row flex-wrap items-center" style={{ gap: 8, marginTop: 16 }}>
        {step === "block"
          ? button("Block", () => void submit(), colors.error)
          : button(step === "sent" ? "Done" : "Send report", () => void submit(), colors.brandUi)}
        {step === "block"
          ? button("Cancel", () => setStep("report"))
          : person
            ? button(`Block ${name}`, () => setStep("block"))
            : null}
      </View>
    </SheetScaffold>
  );
}
