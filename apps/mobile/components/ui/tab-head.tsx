import { type ReactNode } from "react";
import { View } from "react-native";
import { Title } from "@/components/ui/title";
import { Wordmark } from "@/components/ui/wordmark";

/** The top of a tab: the name, what can be done from here, and the headline if the tab has one. */
export function TabHead({ headline, children }: { headline?: string; children?: ReactNode }) {
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, gap: 10 }}>
      <View
        className="flex-row flex-wrap items-center justify-between"
        style={{ minHeight: 44, columnGap: 12 }}
      >
        <Wordmark height={34} />
        <View className="flex-row items-center" style={{ gap: 14 }}>
          {children}
        </View>
      </View>
      {headline ? <Title size={40}>{headline}</Title> : null}
    </View>
  );
}
