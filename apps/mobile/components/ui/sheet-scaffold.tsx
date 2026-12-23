import { type ReactNode, useEffect, useMemo, useRef } from "react";
import {
  View,
  Modal,
  Platform,
  Pressable,
  Animated,
  Easing,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/constants/colors";
import { SectionLabel } from "@/components/ui/section-label";
import {
  KeyboardAwareScrollView,
  type KeyboardAwareScrollViewRef,
  KeyboardStickyView,
} from "react-native-keyboard-controller";

// Owns the keyboard handling (KeyboardAwareScrollView): with `scroll` on, pass no other vertical scroller in children; with scroll={false} the content is fixed or brings its own list. Never wrap in a KeyboardAvoidingView.
// variant="page" is a full-height pageSheet; "bottom" is a bottom-anchored sheet dismissed by backdrop tap.
// variant="panel" is a bottom panel of a fixed `height` that is not a Modal, so what is behind it keeps receiving taps and swipes; the caller owns its close button.

interface SheetScaffoldProps {
  visible: boolean;
  onClose: () => void;
  /** iOS, once the sheet is gone from the screen. */
  onDismiss?: () => void;
  children: ReactNode;
  header?: ReactNode;
  /** Small uppercase heading for a bottom sheet; replaces `header`. */
  title?: string;
  footer?: ReactNode;
  variant?: "page" | "bottom" | "panel";
  scroll?: boolean;
  /** For a talk: stays at the newest words as they come, until the reader scrolls up from them. */
  followEnd?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  maxHeight?: number | `${number}%`;
  stickyFooter?: boolean;
  /** Bottom variants: space under the content (plus the safe-area inset) when there is no footer. Default 12. */
  bottomGap?: number;
  /** Panel variant: required height in points. */
  height?: number;
}

/**
 * For a sheet whose choices open something else: `choose` closes the sheet, then acts. iOS drops a sheet presented while this one is
 * still leaving, so there the act waits for `onDismiss`, which goes to the SheetScaffold.
 */
export function useAfterClose(onClose: () => void) {
  const chosen = useRef<(() => void) | null>(null);
  const onDismiss = () => {
    chosen.current?.();
    chosen.current = null;
  };
  const choose = (act: () => void) => {
    chosen.current = act;
    onClose();
    if (Platform.OS !== "ios") onDismiss();
  };
  return { choose, onDismiss };
}

const FOOTER_CLASS = "border-t border-border-subtle-light dark:border-border-subtle-dark";

export function SheetScaffold({
  visible,
  onClose,
  onDismiss,
  children,
  header,
  title,
  footer,
  variant = "page",
  scroll = true,
  followEnd = false,
  contentContainerStyle,
  maxHeight = "85%",
  stickyFooter = false,
  bottomGap = 12,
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

  const scroller = useRef<KeyboardAwareScrollViewRef>(null);
  const atEnd = useRef(true);
  const follow = {
    scrollEventThrottle: 100,
    onScroll: ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
      atEnd.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 80;
    },
    onContentSizeChange: () => {
      if (atEnd.current) scroller.current?.scrollToEnd({ animated: true });
    },
  };

  const body = scroll ? (
    <KeyboardAwareScrollView
      ref={scroller}
      {...(followEnd ? follow : {})}
      bottomOffset={24}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      showsVerticalScrollIndicator={false}
      style={variant === "bottom" ? undefined : { flex: 1 }}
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
      <Modal
        visible={visible}
        animationType="slide"
        transparent
        onRequestClose={onClose}
        onDismiss={onDismiss}
      >
        <View className="flex-1 justify-end">
          {/* Beside the sheet, never around it: a Pressable is one element to VoiceOver and would hide the sheet inside it. */}
          <Pressable
            className="absolute inset-0"
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={onClose}
            className="rounded-t-3xl bg-bg-elevated-light dark:bg-bg-elevated-dark border-t border-border-subtle-light dark:border-border-subtle-dark"
            style={{ maxHeight, paddingTop: 12 }}
          >
            {title ? (
              <SectionLabel style={{ paddingHorizontal: 20, marginBottom: 8 }}>
                {title}
              </SectionLabel>
            ) : (
              header
            )}
            {body}
            {footerNode ?? <View style={{ height: insets.bottom + bottomGap }} />}
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      onDismiss={onDismiss}
    >
      <SafeAreaView edges={["top"]} className="flex-1 bg-bg-base-light dark:bg-bg-base-dark">
        {header}
        {body}
        {footerNode}
      </SafeAreaView>
    </Modal>
  );
}
