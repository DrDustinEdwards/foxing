import type { ReactNode } from "react";
import { View } from "react-native";
import { Line, Problem } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";

/** A form over the page: its title, its fields, and the button that sends it with why it was refused. Mount it only while it is open, so each opening starts fresh. */
export function FormSheet({
  title,
  action,
  destructive,
  busy,
  disabled,
  done,
  error,
  onClose,
  onSave,
  children,
}: {
  title: string;
  action: string;
  destructive?: boolean;
  busy: boolean;
  disabled?: boolean;
  /** Said once it is sent, for a form that stays open. */
  done?: string | null;
  error: string | null | undefined;
  onClose: () => void;
  onSave: () => void;
  children: ReactNode;
}) {
  return (
    <SheetScaffold
      visible
      onClose={onClose}
      stickyFooter
      contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
      header={<SheetCloseBar onClose={onClose}>{title}</SheetCloseBar>}
      footer={
        <View style={{ gap: 8 }}>
          <Problem error={error} />
          {done ? (
            <Line accessibilityLiveRegion="polite" tone="strong">
              {done}
            </Line>
          ) : null}
          <Button
            label={busy ? "One moment…" : action}
            destructive={destructive}
            disabled={busy || disabled}
            onPress={onSave}
          />
        </View>
      }
    >
      {children}
    </SheetScaffold>
  );
}
