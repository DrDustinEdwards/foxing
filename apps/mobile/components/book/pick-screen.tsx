import type { ReactNode } from "react";
import { ActivityIndicator, ScrollView } from "react-native";
import { BackHeader } from "@/components/ui/back-header";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";

/** The frame of a pick list: back header, a spinner while loading, then a padded scroller. */
export function PickScreen({
  title,
  loading,
  children,
}: {
  title: string;
  loading: boolean;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <Screen>
      <BackHeader title={title} />
      {loading ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 12 }}>
          {children}
        </ScrollView>
      )}
    </Screen>
  );
}
