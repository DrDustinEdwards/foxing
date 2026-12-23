import type { useCompanion } from "@foxing/client";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { ReportSheet } from "@/components/safety/report-sheet";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

// A reply that broke off, or earlier chapters still being summarized; any other code is a refusal asking again will not change.
const RETRYABLE = new Set(["companion", "preparing"]);

/**
 * What stands under an AI answer on every sheet that asks for one: the one-time step naming Anthropic,
 * the Plus line, a failure with a way to ask again, the month's limit, and Report for a finished answer.
 */
export function CompanionStatus({
  companion,
  onRetry,
  onAnswer,
  planLine = "This is a Foxing Plus feature.",
}: {
  companion: ReturnType<typeof useCompanion>;
  /** Asks the same thing again, for a failure such as chapters still being prepared. */
  onRetry?: () => void;
  /** Takes the answer to the request that the Anthropic step interrupted. */
  onAnswer?: (answer: string) => void;
  planLine?: string;
}) {
  const colors = useColors();
  // null until first opened, as ReportButton does.
  const [reporting, setReporting] = useState<boolean | null>(null);
  const line = { fontFamily: Fonts.ui, fontSize: 14, lineHeight: 20, color: colors.textSecondary };
  const action = (label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={companion.pending}
      hitSlop={8}
      style={{ marginTop: 8, alignSelf: "flex-start" }}
    >
      <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.brandText }}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View style={{ marginTop: 8 }}>
      {companion.consentRequired ? (
        <>
          <Text style={line}>
            AI help is run by Anthropic. The passage you select, your questions, and what you have
            read of this book are sent to Anthropic to write the answer. Other readers' notes never
            are.
          </Text>
          {action(
            "Agree and continue",
            () => void companion.consent().then((a) => a && onAnswer?.(a)),
          )}
        </>
      ) : companion.planRequired ? (
        <Text style={line}>{planLine}</Text>
      ) : companion.error ? (
        <>
          <Text accessibilityRole="alert" style={line}>
            {companion.error}
          </Text>
          {onRetry && RETRYABLE.has(companion.errorCode ?? "")
            ? action("Try again", onRetry)
            : null}
        </>
      ) : null}
      {companion.nearLimit ? (
        <Text style={line}>You have used most of this month's AI help. It renews on the 1st.</Text>
      ) : null}
      {companion.messageId && !companion.pending
        ? action("Report this answer", () => setReporting(true))
        : null}
      {reporting !== null && companion.messageId ? (
        <ReportSheet
          visible={reporting}
          targetType="ai_answer"
          targetId={companion.messageId}
          onClose={() => setReporting(false)}
        />
      ) : null}
    </View>
  );
}
