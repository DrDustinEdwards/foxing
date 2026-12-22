// The free word lookup, GET /dictionary/:word. Pass the selected text as it is: the server trims punctuation and
// tries its spellings. An entry never changes while the app is open, so it is fetched once per word.
import type * as W from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";

/** Idle while `word` is null or has no letter or digit. `data.entry` is null when the dictionary does not have the word. */
export function useDictionary(word: string | null, language?: string) {
  const api = useApi();
  const asked = word?.trim() ?? "";
  return useQuery({
    queryKey: keys.dictionary(language ?? "", asked),
    queryFn: () =>
      api.get<{ entry: W.DictionaryEntry | null }>(
        `/dictionary/${encodeURIComponent(asked)}${qs({ language })}`,
      ),
    // Punctuation alone is not a word, and "." as a path segment would not reach the endpoint.
    enabled: /[\p{L}\p{N}]/u.test(asked),
    staleTime: Number.POSITIVE_INFINITY,
  });
}
