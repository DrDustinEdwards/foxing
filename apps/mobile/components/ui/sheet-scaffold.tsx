import { type ReactNode, useEffect, useMemo } from "react";
import {
  View,
  Text,
  Modal,
  Pressable,
  Animated,
  Easing,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { KeyboardAwareScrollView, KeyboardStickyView } from "react-native-keyboard-controller";

// Owns the keyboard handling (KeyboardAwareScrollView): do not pass a ScrollView in children or wrap in a KeyboardAvoidingView; use scroll={false} for short fixed content.
// variant="page" is a full-height pageSheet; "bottom" is a bottom-anchored sheet dismissed by backdrop tap.
// variant="panel" is a bottom panel of a fixed `height` that is not a Modal, so what is behind it keeps receiving taps and swipes; the caller owns its close button.

interface SheetScaffoldProps {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  header?: ReactNode;
  /** Small uppercase heading for a bottom sheet; replaces `header`. */
  title?: string;
  footer?: ReactNode;
  variant?: "page" | "bottom" | "panel";
  scroll?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  maxHeight?: number | `${number}%`;
  stickyFooter?: boolean;
  /** Bottom variants: space under the content (plus the safe-area inset) when there is no footer. Default 12. */
  bottomGap?: number;
  /** Bottom variant: label for the sheet itself, announced by screen readers. */
  accessibilityLabel?: string;
  /** Bottom variant: gives screen readers a labeled close action (and the escape gesture) on the sheet; the backdrop stays hidden from them. */
  closeLabel?: string;
  /** Panel variant: required height in points. */
  height?: number;
}

const FOOTER_CLASS = "border-t border-border-subtle-light dark:border-border-subtle-dark";

export function SheetScaffold({
  visible,
  onClose,
  children,
  header,
  title,
  footer,
  variant = "page",
  scroll = true,
  contentContainerStyle,
  maxHeight = "85%",
  stickyFooter = false,
  bottomGap = 12,
  accessibilityLabel,
  closeLabel,
  height,
}: SheetScaffoldProps) {
  const insets = useSafeAreaInsets();
  const colors = useColors();

  const panelHeight = height ?? 0;
  const slide = useMemo(() => new Animated.Value(panelHeight), [panelHeight]);
  useEffect(() => {
    if (variant !== "panel" || !visible) return;
    slide.setValue(panelHeight);
    Animated.timing(slide, {
      toValue: 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [variant, visible, panelHeight, slide]);

  const body = scroll ? (
    <KeyboardAwareScrollView
      bottomOffset={24}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      showsVerticalScrollIndicator={false}
      style={variant === "page" ? { flex: 1 } : undefined}
      contentContainerStyle={contentContainerStyle}
    >
      {children}
    </KeyboardAwareScrollView>
  ) : (
    <View style={[variant === "bottom" ? undefined : { flex: 1 }, contentContainerStyle]}>
      {children}
    </View>
  );

  const footerView = footer ? (
    <View
      className={FOOTER_CLASS}
      style={{ paddingTop: 12, paddingHorizontal: 16, paddingBottom: insets.bottom + 12 }}
    >
      {footer}
    </View>
  ) : null;

  const footerNode =
    footerView && stickyFooter ? <KeyboardStickyView>{footerView}</KeyboardStickyView> : footerView;

  if (variant === "panel") {
    if (!visible) return null;
    return (
      <Animated.View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: panelHeight,
          transform: [{ translateY: slide }],
        }}
      >
        <View
          className="flex-1 rounded-t-3xl bg-bg-elevated-light dark:bg-bg-elevated-dark border-t border-border-subtle-light dark:border-border-subtle-dark"
          style={{
            shadowColor: colors.shadowMd,
            shadowOpacity: 1,
            shadowRadius: 16,
            shadowOffset: { width: 0, height: -4 },
            elevation: 12,
          }}
        >
          {header}
          {body}
          {footerNode ?? <View style={{ height: insets.bottom }} />}
        </View>
      </Animated.View>
    );
  }

  if (variant === "bottom") {
    return (
      <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
        {/* The backdrop is not an accessibility element (it would swallow the sheet as one "Close sheet" button); the Modal's own dismiss gesture closes it. */}
        <Pressable accessible={false} className="flex-1 justify-end" onPress={onClose}>
          <Pressable
            accessibilityRole="button"
            onPress={(e) => e.stopPropagation()}
            accessibilityViewIsModal
            accessibilityLabel={accessibilityLabel}
            accessibilityActions={closeLabel ? [{ name: "dismiss", label: closeLabel }] : undefined}
            onAccessibilityAction={closeLabel ? onClose : undefined}
            onAccessibilityEscape={closeLabel ? onClose : undefined}
            className="rounded-t-3xl bg-bg-elevated-light dark:bg-bg-elevated-dark border-t border-border-subtle-light dark:border-border-subtle-dark"
            style={{ maxHeight, paddingTop: 12 }}
          >
            {title ? (
              <Text
                style={{
                  fontFamily: Fonts.uiMedium,
                  fontSize: 12,
                  color: colors.textTertiary,
                  textTransform: "uppercase",
                  letterSpacing: 0.6,
                  paddingHorizontal: 20,
                  marginBottom: 8,
                }}
              >
                {title}
              </Text>
            ) : (
              header
            )}
            {body}
            {footerNode ?? <View style={{ height: insets.bottom + bottomGap }} />}
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView edges={["top"]} className="flex-1 bg-bg-base-light dark:bg-bg-base-dark">
        {header}
        {body}
        {footerNode}
      </SafeAreaView>
    </Modal>
  );
}
