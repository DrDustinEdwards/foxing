import { View } from "react-native";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";

export type SleepTimerOption = { kind: "minutes"; minutes: number } | { kind: "end_of_chapter" };

const OPTIONS: SleepTimerOption[] = [
  ...[5, 10, 15, 30, 45, 60].map((minutes) => ({ kind: "minutes" as const, minutes })),
  { kind: "end_of_chapter" },
];

export function SleepTimerSheet({
  visible,
  active,
  onPick,
  onClose,
}: {
  visible: boolean;
  active: SleepTimerOption | null;
  /** Null turns the timer off. */
  onPick: (option: SleepTimerOption | null) => void;
  onClose: () => void;
}) {
  const label = (o: SleepTimerOption) =>
    o.kind === "minutes" ? `${o.minutes} minutes` : "End of chapter";
  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      variant="bottom"
      scroll={false}
      title="Sleep timer"
    >
      <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 16 }}>
        <View className="flex-row flex-wrap" style={{ gap: 10 }}>
          {OPTIONS.map((o) => (
            <Pill
              key={label(o)}
              label={label(o)}
              active={!!active && label(active) === label(o)}
              onPress={() => onPick(o)}
            />
          ))}
        </View>
        {active ? <Button quiet label="Turn off the timer" onPress={() => onPick(null)} /> : null}
      </View>
    </SheetScaffold>
  );
}
