import { MONTH_NAMES } from "@foxing/client";
import { genresWords, monthsWords } from "@foxing/client/stats-words";
import type { ReadingStats } from "@foxing/types";
import type { ReactNode } from "react";
import { View } from "react-native";
import { CARD } from "@/components/ui/card";
import { Line } from "@/components/ui/form-parts";
import { SectionBlock } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";

const BAR = 8;
const TALLEST = 110;

function Chart({ title, alt, children }: { title: string; alt: string; children: ReactNode }) {
  return (
    <SectionBlock title={title} inset={0}>
      <View accessible accessibilityRole="image" accessibilityLabel={alt} className={`${CARD} p-4`}>
        {children}
      </View>
    </SectionBlock>
  );
}

/** Books finished each month of the year, a column for each. */
export function MonthsChart({ monthly, year }: Pick<ReadingStats, "monthly" | "year">) {
  const colors = useColors();
  const most = Math.max(1, ...monthly);
  return (
    <Chart {...monthsWords(monthly, year)}>
      <View className="flex-row items-end" style={{ gap: 4 }}>
        {monthly.map((books, i) => (
          <View key={MONTH_NAMES[i]} style={{ flex: 1, alignItems: "center", gap: 4 }}>
            {books > 0 ? (
              <Line tone="strong" size={12}>
                {books}
              </Line>
            ) : null}
            <View
              style={{
                width: "100%",
                height: books > 0 ? Math.max(BAR, (books / most) * TALLEST) : 2,
                borderRadius: 4,
                backgroundColor: books > 0 ? colors.textPrimary : colors.fill,
              }}
            />
            <Line size={12}>{MONTH_NAMES[i][0]}</Line>
          </View>
        ))}
      </View>
    </Chart>
  );
}

/** The year's most-read genres, a bar for each. */
export function GenresChart({ genres, year }: Pick<ReadingStats, "genres" | "year">) {
  const colors = useColors();
  const { notes, ...words } = genresWords(genres, year);
  const most = Math.max(1, ...genres.map((g) => g.value));
  return (
    <Chart {...words}>
      <View style={{ gap: 14 }}>
        {genres.map((g) => (
          <View key={g.name} style={{ gap: 6 }}>
            <View className="flex-row justify-between" style={{ gap: 12 }}>
              <Line tone="strong" size={15} style={{ flexShrink: 1 }}>
                {g.name}
              </Line>
              <Line size={15}>{g.value}</Line>
            </View>
            <View
              style={{
                width: `${(g.value / most) * 100}%`,
                height: BAR,
                borderRadius: 4,
                backgroundColor: colors.textPrimary,
              }}
            />
          </View>
        ))}
        <Line>{notes}</Line>
      </View>
    </Chart>
  );
}
