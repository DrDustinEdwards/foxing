import { type CompanionRequest, useCompanion } from "@foxing/client";
import { X as XIcon } from "phosphor-react-native";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { CompanionStatus } from "@/components/reader/companion-status";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export function CompanionSheet({
  visible,
  title,
  request,
  onClose,
  children,
  onAnswer,
}: {
  visible: boolean;
  title: string;
  request: CompanionRequest | null;
  onClose: () => void;
  children?: ReactNode;
  onAnswer?: (answer: string) => void;
}) {
  const colors = useColors();
  const companion = useCompanion();
  const key = request ? JSON.stringify(request) : null;
  const onAnswerRef = useRef(onAnswer);
  useLayoutEffect(() => {
    onAnswerRef.current = onAnswer;
  });

  const deliver = (answer: string | null) => answer && onAnswerRef.current?.(answer);

  useEffect(() => {
    if (!visible) {
      companion.reset();
      return;
    }
    if (request) void companion.run(request).then(deliver);
    // oxlint-disable-next-line react/exhaustive-deps -- key stands in for request; companion's run and reset are stable, and onAnswer is read through a ref when the answer lands
  }, [visible, key]);

  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      header={
        <View className="flex-row items-center justify-between px-3 py-2">
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            hitSlop={10}
            className="p-2"
            accessibilityLabel="Close"
          >
            <XIcon color={colors.textPrimary} size={20} />
          </Pressable>
          <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textSecondary }}>
            {title}
          </Text>
          <View style={{ width: 36 }} />
        </View>
      }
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
      <CompanionStatus
        companion={companion}
        onAnswer={deliver}
        onRetry={request ? () => void companion.run(request).then(deliver) : undefined}
      />
    </SheetScaffold>
  );
}
