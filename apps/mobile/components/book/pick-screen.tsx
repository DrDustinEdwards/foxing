import type { ReactNode } from "react";
import { ActivityIndicator, ScrollView } from "react-native";
import { BackHeader } from "@/components/ui/back-header";
import { ErrorState } from "@/components/ui/error-state";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";

/** The frame of a pick list: back header, then a padded scroller once what it shows has loaded, or why it did not. */
export function PickScreen({
  title,
  query,
  notFound,
  children,
}: {
  title: string;
  query?: { isPending: boolean; data: unknown; error: unknown; refetch: () => unknown };
  /** Said when the page is not there. */
  notFound?: string;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <Screen>
      <BackHeader title={title} />
      {query?.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : query?.error && query.data === undefined ? (
        <ErrorState query={query} notFound={notFound} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 12 }}>
          {children}
        </ScrollView>
      )}
    </Screen>
  );
}
