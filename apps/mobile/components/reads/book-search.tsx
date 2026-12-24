import { useListings, useSearch } from "@foxing/client";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, TextInput, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { FieldLabel, inputStyle, Line, Problem } from "@/components/ui/form-parts";
import { useColors } from "@/constants/colors";
import type { PickedBook } from "@foxing/client/read-form";
import { CARD } from "@/components/ui/card";
import { type ListingItem } from "@foxing/types";

type Found = PickedBook & { coverUrl?: string | null; hint: string };

function Result({ book, onPick }: { book: Found; onPick: (book: PickedBook) => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${book.title}, ${book.hint}`}
      onPress={() => onPick({ id: book.id, title: book.title, author: book.author })}
      className={`${CARD} flex-row mt-2 p-3`}
    >
      <CoverBox uri={book.coverUrl} width={40} height={60} radius={4} iconSize={16} />
      <View style={{ flex: 1, marginLeft: 12, justifyContent: "center" }}>
        <Line tone="strong" size={14}>
          {book.title}
        </Line>
        <Line tone="dim" size={12}>
          {book.hint}
        </Line>
      </View>
    </Pressable>
  );
}

/** Books Foxing holds no text for, with a chapter list someone typed. */
function Listings({
  listed,
  onPick,
}: {
  listed: ListingItem[];
  onPick: (book: PickedBook) => void;
}) {
  return listed
    .slice(0, 5)
    .map((l) => (
      <Result
        key={l.book.id}
        book={{ ...l.book, hint: `${l.book.author} · bring your own copy` }}
        onPick={onPick}
      />
    ));
}

/** Search the catalog, and the listings, by title or author and pick one book. */
export function BookSearch({
  label,
  help,
  onPick,
}: {
  label: string;
  help: string;
  onPick: (book: PickedBook) => void;
}) {
  const colors = useColors();
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(query.trim().length >= 2 ? query.trim() : ""), 300);
    return () => clearTimeout(t);
  }, [query]);
  const search = useSearch(term);
  const listings = useListings(term);
  const listed = term ? (listings.data?.listings ?? []) : [];
  const results = term ? (search.data?.books ?? []).slice(0, 10) : [];
  const pick = (book: PickedBook) => {
    setQuery("");
    setTerm("");
    onPick(book);
  };

  return (
    <View>
      <FieldLabel marginTop={0}>{label}</FieldLabel>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search the catalog by title or author"
        placeholderTextColor={colors.textSecondary}
        accessibilityLabel={label}
        accessibilityHint={help}
        style={inputStyle(colors)}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Line tone="dim" size={12} style={{ marginTop: 4 }}>
        {help}
      </Line>
      {term.length > 0 && search.isFetching ? (
        <View style={{ padding: 12, alignItems: "center" }}>
          <ActivityIndicator color={colors.brandUi} />
        </View>
      ) : null}
      {results.map((b) => (
        <Result key={b.id} book={{ ...b, hint: b.author }} onPick={pick} />
      ))}
      <Listings listed={listed} onPick={pick} />
      {term &&
      !search.isFetching &&
      !listings.isFetching &&
      results.length + listed.length === 0 ? (
        search.isError || listings.isError ? (
          <Problem error="The search did not work. Try again." />
        ) : (
          <Line accessibilityLiveRegion="polite">No books found.</Line>
        )
      ) : null}
    </View>
  );
}
