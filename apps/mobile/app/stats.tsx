import { failedRequestMessage, goalIsCurrent, useGoals, useStats } from "@foxing/client";
import { NO_GOALS, goalWords, statsTiles } from "@foxing/client/stats-words";
import type * as W from "@foxing/types";
import { ActivityIndicator, View } from "react-native";
import { PickScreen } from "@/components/book/pick-screen";
import { GenresChart, MonthsChart } from "@/components/profile/stats-charts";
import { CARD } from "@/components/ui/card";
import { Line, Problem, useNow } from "@/components/ui/form-parts";
import { ProgressBar } from "@/components/ui/progress-bar";
import { SectionBlock } from "@/components/ui/section-label";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";

export default function StatsScreen() {
  const query = useStats();
  const stats = query.data;
  return (
    <PickScreen title="Your stats" query={query}>
      {stats ? (
        <>
          <View className="flex-row flex-wrap" style={{ gap: 6 }}>
            {statsTiles(stats).map(([label, value]) => (
              <View
                key={label}
                accessible
                accessibilityLabel={`${label}: ${value}`}
                className={`${CARD} p-4`}
                style={{ flexGrow: 1, flexBasis: "45%", gap: 2 }}
              >
                <Title>{value}</Title>
                <Line size={14}>{label}</Line>
              </View>
            ))}
          </View>
          {stats.finishedThisYear > 0 ? (
            <MonthsChart monthly={stats.monthly} year={stats.year} />
          ) : null}
          {stats.genres.length > 0 ? <GenresChart genres={stats.genres} year={stats.year} /> : null}
          <Goals />
        </>
      ) : null}
    </PickScreen>
  );
}

function Goals() {
  const colors = useColors();
  const query = useGoals();
  const now = new Date(useNow());
  const goals = query.data?.filter(({ goal }) => goalIsCurrent(goal, now));
  return (
    <SectionBlock title="Goals" inset={0}>
      {goals ? (
        <View style={{ gap: 6 }}>
          {goals.length === 0 ? <Line size={14}>{NO_GOALS}</Line> : null}
          {goals.map((g) => (
            <GoalRow key={g.goal.id} {...g} />
          ))}
        </View>
      ) : query.isError ? (
        <Problem error={failedRequestMessage(query.error)} />
      ) : (
        <ActivityIndicator color={colors.brandUi} />
      )}
    </SectionBlock>
  );
}

function GoalRow({ goal, progress }: W.GoalWithProgress) {
  const words = goalWords(goal, progress);
  return (
    <View
      accessible
      accessibilityLabel={words.spoken}
      className={`${CARD} p-4`}
      style={{ gap: 10 }}
    >
      <View className="flex-row justify-between" style={{ gap: 12 }}>
        <Line tone="strong" size={15} style={{ flexShrink: 1 }}>
          {words.label}
        </Line>
        <Line size={15}>{words.display}</Line>
      </View>
      <ProgressBar ratio={progress / goal.target} />
    </View>
  );
}
