import { Screen } from "@/components/ui/screen";
import { MONTH_NAMES, useGoals, useStats, useStreak } from "@foxing/client";
import { ActivityIndicator, ScrollView } from "react-native";
import { useColors } from "@/constants/colors";
import { BackHeader } from "@/components/ui/back-header";
import { ErrorState } from "@/components/ui/error-state";
import { useNow } from "@/components/ui/form-parts";
import { GoalCard } from "@/components/goals/goal-card";
import { StreakCard } from "@/components/goals/streak-card";
import { WeeklySummaryCard } from "@/components/goals/weekly-summary-card";

export default function GoalsScreen() {
  const colors = useColors();
  const goals = useGoals();
  const streak = useStreak().data ?? null;
  const week = useStats().data?.week ?? [];
  const now = new Date(useNow());
  const year = now.getFullYear();

  return (
    <Screen>
      <BackHeader title="Reading goals" />
      {goals.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : !goals.data ? (
        <ErrorState query={goals} />
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 48 }}
        >
          <GoalCard
            goals={goals.data}
            period="year"
            title={`${year} goal`}
            when={`in ${year}`}
            max={200}
            now={now}
          />
          <GoalCard
            goals={goals.data}
            period="month"
            title={`${MONTH_NAMES[now.getMonth()]} goal`}
            when="this month"
            max={50}
            now={now}
          />
          <GoalCard
            goals={goals.data}
            period="week"
            title="This week"
            when="this week"
            max={14}
            now={now}
          />
          <StreakCard streak={streak} />
          <WeeklySummaryCard days={week} />
        </ScrollView>
      )}
    </Screen>
  );
}
