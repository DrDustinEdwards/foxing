import { CARD } from "@/components/ui/card";
import { useBookStatuses, useSearch, useSetBookStatus } from "@foxing/client";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";
import { type Href, useLocalSearchParams, useRouter } from "expo-router";
import { MagnifyingGlass, X as XIcon } from "phosphor-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { SHELF_LABELS } from "@foxing/types";
import {
  AuthorResult,
  BookResult,
  ClubResult,
  PersonResult,
} from "@/components/search/search-results";
import { BackHeader } from "@/components/ui/back-header";
import { ErrorState } from "@/components/ui/error-state";
import { Line, Problem } from "@/components/ui/form-parts";
import { Pill } from "@/components/ui/pill";
import { Screen } from "@/components/ui/screen";
import { SearchField } from "@/components/ui/search-field";
import { SectionBlock, SectionLabel } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { readerKey } from "@/lib/api";
import { clubPath } from "@/lib/club-words";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "books", label: "Books" },
  { id: "authors", label: "Authors" },
  { id: "people", label: "People" },
  { id: "clubs", label: "Clubs" },
] as const;

const MAX_RECENT = 10;

/** What this reader last looked for, newest first, kept on the phone. */
function useRecent() {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    const load = async () => {
      // Throws when signed out, and what was kept may not be a list.
      const kept: unknown = JSON.parse((await AsyncStorage.getItem(readerKey("searches"))) ?? "[]");
      if (Array.isArray(kept)) setRecent(kept as string[]);
    };
    void load().catch(Sentry.captureException);
  }, []);
  const save = (next: string[]) => {
    setRecent(next);
    void AsyncStorage.setItem(readerKey("searches"), JSON.stringify(next)).catch(
      Sentry.captureException,
    );
  };
  const without = (term: string) => recent.filter((r) => r !== term);
  return {
    recent,
    remember: (term: string) => {
      if (term.length >= 2) save([term, ...without(term)].slice(0, MAX_RECENT));
    },
    forget: (term: string) => save(without(term)),
  };
}

export default function SearchScreen() {
  const colors = useColors();
  const router = useRouter();
  const setBookStatus = useSetBookStatus();
  const [query, setQuery] = useState(useLocalSearchParams<{ q?: string }>().q ?? "");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const { recent, remember, forget } = useRecent();
  const search = useSearch(query);

  const term = query.trim();
  const shown = <K extends "books" | "authors" | "people" | "clubs">(kind: K) =>
    (filter === "all" || filter === kind ? search.data?.[kind] : undefined) ?? [];
  const books = shown("books");
  const authors = shown("authors");
  const people = shown("people");
  const clubs = shown("clubs");
  const found = books.length + authors.length + people.length + clubs.length;
  // Until the shelves are known, adding could move a book off the one it is on.
  const statuses = useBookStatuses().data;

  const open = (name: string, href: Href) => {
    remember(name);
    router.push(href);
  };

  return (
    <Screen>
      <BackHeader>
        <SearchField
          className="flex-1 ml-1"
          label="Search Foxing"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => remember(term)}
          autoFocus
        />
      </BackHeader>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: 12, gap: 6, paddingBottom: 4 }}
      >
        {FILTERS.map((f) => (
          <Pill
            key={f.id}
            label={f.label}
            active={filter === f.id}
            onPress={() => setFilter(f.id)}
            compact
          />
        ))}
      </ScrollView>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
      >
        <Problem error={setBookStatus.error} />

        {term.length < 2 && recent.length > 0 ? (
          <>
            <SectionLabel style={{ marginBottom: 8 }}>Recent searches</SectionLabel>
            {recent.map((r) => (
              <View key={r} className="flex-row items-center mb-1">
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setQuery(r)}
                  className={`${CARD} flex-row items-center flex-1 px-3 py-3`}
                >
                  <MagnifyingGlass color={colors.textSecondary} size={12} />
                  <Line tone="strong" numberOfLines={1} style={{ flex: 1, marginLeft: 8 }}>
                    {r}
                  </Line>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${r} from recent searches`}
                  onPress={() => forget(r)}
                  hitSlop={6}
                  className="p-3"
                >
                  <XIcon color={colors.textSecondary} size={14} />
                </Pressable>
              </View>
            ))}
          </>
        ) : null}

        {search.data?.fuzzy && books.length > 0 ? (
          <Line size={12}>No exact matches, so these are the closest.</Line>
        ) : null}
        {books.length > 0 ? (
          <SectionBlock inset={0} title="Books">
            {books.map((b) => (
              <BookResult
                key={b.id}
                hit={b}
                shelf={statuses && SHELF_LABELS[statuses[b.id]]}
                onPress={() => open(b.title, `/book/${b.slug}`)}
                onAdd={
                  statuses && (() => setBookStatus.fire({ bookId: b.id, status: "want", book: b }))
                }
              />
            ))}
          </SectionBlock>
        ) : null}
        {authors.length > 0 ? (
          <SectionBlock inset={0} title="Authors">
            {authors.map((a) => (
              <AuthorResult
                key={a.slug}
                hit={a}
                onPress={() => open(a.name, `/author/${a.slug}`)}
              />
            ))}
          </SectionBlock>
        ) : null}
        {people.length > 0 ? (
          <SectionBlock inset={0} title="People">
            {people.map((p) => (
              <PersonResult
                key={p.username}
                hit={p}
                onPress={() => open(p.displayName, `/u/${p.username}`)}
              />
            ))}
          </SectionBlock>
        ) : null}
        {clubs.length > 0 ? (
          <SectionBlock inset={0} title="Clubs">
            {clubs.map((c) => (
              <ClubResult
                key={c.id}
                hit={c}
                onPress={() => open(c.name, c.kind === "club" ? clubPath(c.id) : `/reads/${c.id}`)}
              />
            ))}
          </SectionBlock>
        ) : null}

        {term.length < 2 || found > 0 ? null : search.isFetching ? (
          <ActivityIndicator color={colors.brandUi} style={{ marginTop: 32 }} />
        ) : search.isError ? (
          <ErrorState query={search} />
        ) : (
          <Line
            accessibilityLiveRegion="polite"
            style={{ textAlign: "center", marginTop: 32 }}
          >{`No results for "${term}".`}</Line>
        )}
      </ScrollView>
    </Screen>
  );
}
