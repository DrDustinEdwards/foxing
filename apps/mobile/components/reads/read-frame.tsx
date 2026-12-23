import type { QueryKey } from "@tanstack/react-query";
import type { ReactNode, Ref } from "react";
import { ActivityIndicator, type ScrollViewInstance } from "react-native";
import { BackHeader } from "@/components/ui/back-header";
import { ErrorScreen, isNotFound } from "@/components/ui/error-state";
import { PullScroll } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";

/** The frame of a read's screens: a spinner, then not found or failed, then the read's title over a page that pulls to refresh. */
export function ReadFrame<T>({
  query,
  notFound,
  title,
  refresh,
  scrollRef,
  keyboard,
  footer,
  action,
  children,
}: {
  query: {
    data: T | undefined;
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  notFound: string;
  title: (data: T) => string;
  refresh: QueryKey[];
  scrollRef?: Ref<ScrollViewInstance>;
  /** The page has fields to type in. */
  keyboard?: boolean;
  /** Stays under the page: the box that writes a post. */
  footer?: ReactNode;
  /** Beside the title. */
  action?: (data: T) => ReactNode;
  children: (data: T) => ReactNode;
}) {
  const colors = useColors();
  if (query.isPending) {
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  }
  const data = query.data;
  // A page that has since gone (the reader left a link-only read) is not found, whatever copy is still held.
  if (data === undefined || (query.isError && isNotFound(query.error)))
    return <ErrorScreen query={query} notFound={notFound} />;
  return (
    <Screen>
      <BackHeader title={title(data)}>{action?.(data)}</BackHeader>
      <PullScroll ref={scrollRef} refresh={refresh} inset={16} keyboard={keyboard}>
        {children(data)}
      </PullScroll>
      {footer}
    </Screen>
  );
}
