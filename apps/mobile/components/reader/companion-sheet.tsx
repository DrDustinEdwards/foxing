import { type CompanionRequest, useCompanion } from "@foxing/client";
import { type ReactNode, useEffect } from "react";
import { ActivityIndicator, Text } from "react-native";
import { CompanionStatus } from "@/components/reader/companion-status";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** One request to the companion and its answer. Mount it only while it is open. */
export function CompanionSheet({
  title,
  request,
  onClose,
  children,
  under,
}: {
  title: string;
  /** Null asks nothing yet; a new one replaces the answer. */
  request: CompanionRequest | null;
  onClose: () => void;
  children?: ReactNode;
  /** Goes under a finished answer. */
  under?: (answer: string) => ReactNode;
}) {
  const colors = useColors();
  const companion = useCompanion();
  const { run, reset } = companion;
  const key = request && JSON.stringify(request);

  useEffect(() => {
    if (key) void run(JSON.parse(key) as CompanionRequest);
    return reset;
  }, [key, run, reset]);

  return (
    <SheetScaffold
      visible
      onClose={onClose}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      header={<SheetCloseBar onClose={onClose}>{title}</SheetCloseBar>}
    >
      {children}
      {companion.text ? (
        <Text
          selectable
          style={{
            fontFamily: Fonts.body,
            fontSize: 16,
            lineHeight: 25,
            color: colors.textPrimary,
          }}
        >
          {companion.text}
        </Text>
      ) : companion.pending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 16 }} />
      ) : null}
      {companion.text && !companion.pending && !companion.error ? under?.(companion.text) : null}
      <CompanionStatus
        companion={companion}
        onRetry={request ? () => void run(request) : undefined}
      />
    </SheetScaffold>
  );
}
