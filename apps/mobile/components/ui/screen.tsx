import { type ReactNode } from "react";
import { type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

interface ScreenProps {
  children: ReactNode;
  edges?: readonly Edge[];
  className?: string;
  style?: StyleProp<ViewStyle>;
  /** Chrome that overlays content (bars, toasts, sheet bodies): inset only, no fill and no flex-1. */
  bare?: boolean;
  pointerEvents?: ViewProps["pointerEvents"];
}

const DEFAULT_EDGES: readonly Edge[] = ["top", "bottom"];

export function Screen({
  children,
  edges = DEFAULT_EDGES,
  className,
  style,
  bare = false,
  pointerEvents,
}: ScreenProps) {
  return (
    <SafeAreaView
      edges={edges}
      className={`${bare ? "" : "flex-1 bg-bg-base-light dark:bg-bg-base-dark"}${className ? ` ${className}` : ""}`.trim()}
      style={style}
      pointerEvents={pointerEvents}
    >
      {children}
    </SafeAreaView>
  );
}
