import { useSearch } from "@foxing/client";
import { useState } from "react";
import { ActivityIndicator, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { useColors } from "@/constants/colors";
import { PersonRow } from "@/components/profile/person-row";
import { BackHeader } from "@/components/ui/back-header";
import { ErrorState } from "@/components/ui/error-state";
import { Line } from "@/components/ui/form-parts";
import { Screen } from "@/components/ui/screen";
import { SearchField } from "@/components/ui/search-field";

export default function DiscoverReadersScreen() {
  const colors = useColors();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const search = useSearch(query);
  const people = search.data?.people ?? [];
  const hint = { textAlign: "center", marginTop: 24 } as const;

  return (
    <Screen>
      <BackHeader title="Find readers" />
      <SearchField
        className="mx-4 mb-3"
        label="Search by name or @username"
        value={query}
        onChangeText={setQuery}
        autoFocus
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
      >
        {people.map((p) => (
          <PersonRow key={p.username} person={p} onPress={() => router.push(`/u/${p.username}`)} />
        ))}
        {people.length > 0 ? null : query.trim().length < 2 ? (
          <Line style={hint}>Type at least two letters.</Line>
        ) : search.isFetching ? (
          <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
        ) : search.isError ? (
          <ErrorState query={search} />
        ) : (
          <Line accessibilityLiveRegion="polite" style={hint}>
            {`No readers match "${query.trim()}".`}
          </Line>
        )}
      </ScrollView>
    </Screen>
  );
}
