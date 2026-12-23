import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type Ref, useRef, useState } from "react";
import { RefreshControl, ScrollView, type ScrollViewInstance } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useColors } from "@/constants/colors";

/** The pull that asks again for the data under `refresh`, for a list's `refreshControl`. It spins for a pull alone, never for a refetch behind the page. */
export function usePull(refresh: QueryKey[]) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all(refresh.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    setRefreshing(false);
  };
  return (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      tintColor={colors.brandUi}
    />
  );
}

/**
 * A page of posts that goes to its newest one after the reader sends: `scroll` is for the scroll view, `toNewest` for the send. The
 * new row comes with the refetch behind the send, so the page follows once more when it is laid out. `openThere` starts at the end.
 */
export function useToNewest(openThere = false) {
  const ref = useRef<ScrollViewInstance>(null);
  const due = useRef<"jump" | "glide" | null>(openThere ? "jump" : null);
  return {
    toNewest: () => {
      due.current = "glide";
      ref.current?.scrollToEnd({ animated: true });
    },
    scroll: {
      ref: ref as Ref<ScrollViewInstance>,
      onContentSizeChange: () => {
        if (due.current) ref.current?.scrollToEnd({ animated: due.current === "glide" });
        due.current = null;
      },
      onScrollBeginDrag: () => {
        due.current = null;
      },
    },
  };
}

/** A screen's scrolling page; pulling it down asks again for the data under `refresh`. */
export function PullScroll({
  refresh,
  inset = 0,
  keyboard,
  scroll,
  children,
}: {
  refresh: QueryKey[];
  /** Space at the sides, for a page that does not set its own. */
  inset?: number;
  /** For a page with fields to type in: the one being typed in stays above the keyboard. Such a page takes no `scroll`. */
  keyboard?: boolean;
  scroll?: ReturnType<typeof useToNewest>["scroll"];
  children: ReactNode;
}) {
  const page = {
    contentContainerStyle: { paddingBottom: 48, paddingHorizontal: inset },
    refreshControl: usePull(refresh),
  };
  return keyboard ? (
    <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" {...page}>
      {children}
    </KeyboardAwareScrollView>
  ) : (
    <ScrollView {...scroll} {...page}>
      {children}
    </ScrollView>
  );
}
