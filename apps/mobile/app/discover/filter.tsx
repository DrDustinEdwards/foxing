import { useBrowse } from "@foxing/client";
import { useRef, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useColors } from "@/constants/colors";
import { BookTile } from "@/components/book/book-tile";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Line } from "@/components/ui/form-parts";
import { Screen } from "@/components/ui/screen";

const FILTERS = ["subject", "era", "length"] as const;

export default function DiscoverFilterScreen() {
  const colors = useColors();
  const router = useRouter();
  const { type, value, label } = useLocalSearchParams<{
    type: string;
    value: string;
    label?: string;
  }>();
  const [page, setPage] = useState(1);
  // Of a link's words only these three filter the list; any other shows the whole catalog.
  const filter = FILTERS.find((f) => f === type);
  const browse = useBrowse({ ...(filter ? { [filter]: value } : {}), page });
  const books = browse.data?.books ?? [];
  const pages = browse.data?.pageCount ?? 1;
  // The page before stays up while the next loads, so the list goes back to its top at the turn.
  const list = useRef<FlatList>(null);
  const turn = (to: number) => {
    setPage(to);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };

  return (
    <Screen>
      <BackHeader title={label ?? value} />
      {!browse.data ? (
        browse.isError ? (
          <ErrorState query={browse} />
        ) : (
          <ActivityIndicator color={colors.brandUi} style={{ marginTop: 48 }} />
        )
      ) : (
        <FlatList
          ref={list}
          data={books}
          keyExtractor={(b) => b.id}
          numColumns={2}
          contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 14 }}
          columnWrapperStyle={{ justifyContent: "space-between" }}
          ListEmptyComponent={<Line style={{ textAlign: "center" }}>Nothing matches.</Line>}
          ListFooterComponent={
            pages > 1 ? (
              <View className="flex-row items-center justify-between">
                <Button
                  quiet
                  label="Previous"
                  disabled={page <= 1}
                  onPress={() => turn(page - 1)}
                />
                <Line size={12}>{`Page ${page} of ${pages}`}</Line>
                <Button
                  quiet
                  label="Next"
                  disabled={page >= pages}
                  onPress={() => turn(page + 1)}
                />
              </View>
            ) : undefined
          }
          renderItem={({ item }) => (
            <BookTile book={item} onPress={() => router.push(`/book/${item.slug}`)} />
          )}
        />
      )}
    </Screen>
  );
}
