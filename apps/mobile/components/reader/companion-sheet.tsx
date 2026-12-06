import { PLUS_URL } from "@/lib/links";
import { type CompanionRequest, useCompanion } from "@foxing/client";
import { X as XIcon } from "phosphor-react-native";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { ActivityIndicator, Linking, Pressable, Text, View } from "react-native";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export function CompanionSheet({
  visible,
  title,
  request,
  onClose,
  children,
  footer,
  onAnswer,
}: {
  visible: boolean;
  title: string;
  request: CompanionRequest | null;
  onClose: () => void;
  children?: ReactNode;
  footer?: (answer: string) => ReactNode;
  onAnswer?: (answer: string) => void;
}) {
  const colors = useColors();
  const companion = useCompanion();
  const key = request ? JSON.stringify(request) : null;
  const onAnswerRef = useRef(onAnswer);
  useLayoutEffect(() => {
    onAnswerRef.current = onAnswer;
  });

  useEffect(() => {
    if (!visible) {
      companion.reset();
      return;
    }
    if (request)
      void companion.run(request).then((answer) => answer && onAnswerRef.current?.(answer));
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
      {companion.planRequired ? (
        <View>
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 15,
              color: colors.textPrimary,
              lineHeight: 22,
            }}
          >
            This is a Foxing Plus feature.
          </Text>
          <Pressable
            onPress={() => void Linking.openURL(PLUS_URL)}
            accessibilityRole="link"
            style={{ marginTop: 10 }}
          >
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.brandText }}>
              See Foxing Plus
            </Text>
          </Pressable>
        </View>
      ) : companion.error ? (
        <Text
          accessibilityRole="alert"
          style={{ fontFamily: Fonts.ui, fontSize: 14, color: colors.textSecondary }}
        >
          {companion.error}
        </Text>
      ) : companion.text ? (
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
      {footer && companion.text && !companion.pending ? footer(companion.text) : null}
    </SheetScaffold>
  );
}
