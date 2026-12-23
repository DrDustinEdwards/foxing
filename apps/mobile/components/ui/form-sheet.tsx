import type { ReactNode } from "react";
import { View } from "react-native";
import { Problem } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";

/** A form over the page: its title, its fields, and the button that sends it with why it was refused. */
export function FormSheet({
  title,
  action,
  busy,
  disabled,
  error,
  onClose,
  onSave,
  children,
}: {
  title: string;
  action: string;
  busy: boolean;
  disabled?: boolean;
  error: string | null | undefined;
  onClose: () => void;
  onSave: () => void;
  children: ReactNode;
}) {
  return (
    <SheetScaffold
      visible
      onClose={onClose}
      contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
      header={<SheetCloseBar onClose={onClose}>{title}</SheetCloseBar>}
      footer={
        <View style={{ gap: 8 }}>
          <Problem error={error} />
          <Button
            label={busy ? "Saving..." : action}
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
