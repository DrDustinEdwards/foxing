import { qs, useApi } from "@foxing/client";
import type { ListingItem, SearchSuggest } from "@foxing/types";
import { Combobox, type ComboboxOption } from "capsomer/react/combobox";
import { useRef } from "react";

export type SuggestedBook = SearchSuggest["books"][number];

export function BookCombobox({
  label,
  help,
  placeholder = "Search the catalog by title or author",
  error,
  disabled,
  listings,
  onPick,
}: {
  label: string;
  help?: React.ReactNode;
  placeholder?: string;
  error?: React.ReactNode;
  disabled?: boolean;
  /** Also find listings: books Foxing holds no text for, with a chapter list someone typed. */
  listings?: boolean;
  onPick: (book: SuggestedBook) => void;
}) {
  const api = useApi();
  const found = useRef(new Map<string, SuggestedBook>());

  async function search(q: string, signal: AbortSignal): Promise<ComboboxOption[]> {
    const [{ books }, listed] = await Promise.all([
      api.get<SearchSuggest>(`/search/suggest${qs({ q })}`, signal),
      listings
        ? api.get<{ listings: ListingItem[] }>(`/listings${qs({ q })}`, signal)
        : { listings: [] },
    ]);
    const typed = listed.listings.map((l) => ({ ...l.book, hint: `${l.book.author} · a listing` }));
    found.current = new Map([...books, ...typed].map((b) => [b.id, b]));
    return [
      ...books.map((b) => ({ value: b.id, label: b.title, hint: b.author })),
      ...typed.map((b) => ({ value: b.id, label: b.title, hint: b.hint })),
    ];
  }

  return (
    <Combobox
      label={label}
      help={help}
      placeholder={placeholder}
      error={error}
      disabled={disabled}
      items={[]}
      search={search}
      minSearchLength={2}
      value={null}
      onValueChange={(id) => {
        const book = id ? found.current.get(id) : undefined;
        if (book) onPick(book);
      }}
    />
  );
}
