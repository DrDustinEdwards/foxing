import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type Ref, useState } from "react";
import { RefreshControl, ScrollView, type ScrollViewInstance } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useColors } from "@/constants/colors";

/** A screen's scrolling page; pulling it down asks again for the data under `refresh`. */
export function PullScroll({
  refresh,
  inset = 0,
  keyboard,
  ref,
  children,
}: {
  refresh: QueryKey[];
  /** Space at the sides, for a page that does not set its own. */
  inset?: number;
  /** For a page with fields to type in: the one being typed in stays above the keyboard. Such a page takes no `ref`. */
  keyboard?: boolean;
  ref?: Ref<ScrollViewInstance>;
  children: ReactNode;
}) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all(refresh.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    setRefreshing(false);
  };
  const page = {
    contentContainerStyle: { paddingBottom: 48, paddingHorizontal: inset },
    refreshControl: (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={() => void onRefresh()}
        tintColor={colors.brandUi}
      />
    ),
  };
  return keyboard ? (
    <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" {...page}>
      {children}
    </KeyboardAwareScrollView>
  ) : (
    <ScrollView ref={ref} {...page}>
      {children}
    </ScrollView>
  );
}
