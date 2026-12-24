import {
  currentGoalPeriod,
  goalIsCurrent,
  useCreateGoal,
  useDeleteGoal,
  useUpdateGoal,
} from "@foxing/client";
import type * as W from "@foxing/types";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { confirmAct, inputStyle, Line, Problem } from "@/components/ui/form-parts";
import { ProgressBar } from "@/components/ui/progress-bar";
import { SectionBlock } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";

const DAY = 86_400_000;

/** The day this year's goal is met at the pace so far; null before the first book and once it is met. */
function projectedDay(finished: number, target: number, now: Date): string | null {
  if (finished === 0 || finished >= target) return null;
  const days = Math.max(1, (now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / DAY);
  return new Date(
    now.getTime() + ((target - finished) / (finished / days)) * DAY,
  ).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** How many books the reader means to finish in a year, a month, or a week, and how far they are. */
export function GoalCard({
  goals,
  period,
  title,
  when,
  max,
  now,
}: {
  goals: W.GoalWithProgress[];
  period: W.Goal["periodType"];
  title: string;
  /** "in 2026", "this month". */
  when: string;
  max: number;
  now: Date;
}) {
  const colors = useColors();
  const row = goals.find(
    ({ goal }) => goal.type === "books" && goal.periodType === period && goalIsCurrent(goal, now),
  );
  const create = useCreateGoal();
  const update = useUpdateGoal();
  const remove = useDeleteGoal();
  const saved = row ? String(row.goal.target) : "";
  const [draft, setDraft] = useState(saved);
  const [followed, setFollowed] = useState(saved);
  if (saved !== followed) {
    setFollowed(saved);
    setDraft(saved);
  }
  const target = Number(draft);
  const busy = create.pending || update.pending;
  const projected =
    row && period === "year" ? projectedDay(row.progress, row.goal.target, now) : null;

  return (
    <SectionBlock title={title} inset={0}>
      <View className={`${CARD} p-4`} style={{ gap: 14 }}>
        <View className="flex-row items-center gap-2">
          <TextInput
            value={draft}
            onChangeText={(typed) => {
              const digits = typed.replace(/\D/g, "");
              setDraft(digits && String(Math.min(max, Number(digits))));
            }}
            keyboardType="number-pad"
            maxLength={3}
            placeholder={period === "year" ? "12" : "4"}
            placeholderTextColor={colors.textSecondary}
            accessibilityLabel={`Books to read ${when}`}
            accessibilityHint={`Up to ${max}`}
            style={[inputStyle(colors), { width: 72, fontSize: 20, textAlign: "center" }]}
          />
          <Line size={14} style={{ flex: 1 }}>
            {target === 1 ? "book" : "books"} {when}
          </Line>
          <Button
            label={busy ? "Saving…" : "Save"}
            accessibilityLabel={`Save: ${title}`}
            disabled={busy || target < 1 || draft === saved}
            onPress={() =>
              row
                ? update.fire({ id: row.goal.id, target })
                : create.fire({
                    type: "books",
                    target,
                    periodType: period,
                    ...currentGoalPeriod(period, now),
                  })
            }
          />
        </View>
        {row ? (
          <View style={{ gap: 6 }}>
            <ProgressBar ratio={row.progress / row.goal.target} />
            <View className="flex-row items-center justify-between" style={{ gap: 12 }}>
              <Line tone="dim" size={12} style={{ flexShrink: 1 }}>
                {row.progress} of {row.goal.target} {row.goal.target === 1 ? "book" : "books"}
                {projected ? `, on pace for ${projected}` : ""}
              </Line>
              <Button
                label="Remove"
                quiet
                accessibilityLabel={`Remove: ${title}`}
                disabled={remove.pending}
                onPress={() =>
                  confirmAct({
                    title: "Remove this goal?",
                    body: ["The books you have read stay as they are."],
                    action: "Remove",
                    cancelLabel: "Keep it",
                    destructive: true,
                    perform: () => remove.fire({ id: row.goal.id }),
                  })
                }
              />
            </View>
          </View>
        ) : null}
        <Problem error={create.error ?? update.error ?? remove.error} />
      </View>
    </SectionBlock>
  );
}
