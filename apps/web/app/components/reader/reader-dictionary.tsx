// What the reader's Define and Explain open. A word or short phrase gets the free dictionary (Wiktionary's entry from
// our own table); a longer passage, the top bar's Ask and the dictionary's "More about this word" get the Plus companion.
import { useDictionary } from "@foxing/client";
import type { DictionarySense } from "@foxing/types";
import { useState } from "react";
import { useCompanionPanel } from "./reader-companion";
import { SidePanel } from "./reader-panels";

const SENSES_SHOWN = 6;

/** A selection the dictionary can hold: up to four words ("by and by"). */
export function isDefinable(text: string): boolean {
  const t = text.trim();
  return /[\p{L}\p{N}]/u.test(t) && t.length <= 80 && t.split(/\s+/).length <= 4;
}

function Senses({ senses }: { senses: DictionarySense[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? senses : senses.slice(0, SENSES_SHOWN);
  return (
    <div className="cap-stack" data-gap="2">
      <ol className="cap-stack fx-reader-senses" data-gap="2">
        {shown.map((s, i) => (
          <li key={`${s.partOfSpeech}:${s.definition}`} className="cap-text">
            {s.partOfSpeech !== shown[i - 1]?.partOfSpeech ? (
              <span className="fx-reader-panels-label-4">{s.partOfSpeech} </span>
            ) : null}
            {s.definition}
            {s.example ? <q className="fx-reader-sense-example">{s.example}</q> : null}
          </li>
        ))}
      </ol>
      {senses.length > SENSES_SHOWN ? (
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer" : `Show all ${senses.length}`}
        </button>
      ) : null}
    </div>
  );
}

function DictionaryPanel({ text, onMore }: { text: string; onMore: () => void }) {
  const { data, isPending, isError, refetch } = useDictionary(text);
  const entry = data?.entry;
  return (
    <div className="cap-stack" data-gap="4" aria-live="polite">
      {isPending ? <p className="cap-text">Looking up...</p> : null}
      {isError ? (
        <div className="cap-stack" data-gap="2">
          <p className="cap-text" role="alert">
            Could not look that up.
          </p>
          <button type="button" className="cap-btn self-start" onClick={() => void refetch()}>
            Try again
          </button>
        </div>
      ) : null}
      {data && !entry ? <p className="cap-text">No dictionary entry for “{text.trim()}”.</p> : null}
      {entry ? (
        <>
          <h3 className="cap-title" data-size="4">
            {entry.word}
          </h3>
          <Senses senses={entry.senses} />
          {entry.related.map((other) => (
            <section key={other.word} className="cap-stack" data-gap="2">
              <h3 className="cap-title" data-size="5">
                <a href={other.url} target="_blank" rel="noreferrer">
                  {other.word}
                </a>
              </h3>
              <Senses senses={other.senses} />
            </section>
          ))}
          <p className="cap-text" data-size="small" data-tone="dim">
            From{" "}
            <a href={entry.credit.url} target="_blank" rel="noreferrer">
              {entry.credit.source}
            </a>
            , shortened.{" "}
            <a href={entry.credit.licenseUrl} target="_blank" rel="noreferrer">
              {entry.credit.license}
            </a>
            .
          </p>
        </>
      ) : null}
      <button type="button" className="cap-btn" onClick={onMore}>
        More about this {/\s/.test(text.trim()) ? "phrase" : "word"}
      </button>
    </div>
  );
}

/** `open` shows the dictionary for a word and the companion for anything else; `panel` is whichever is open. */
export function useReaderHelp(
  bookId: string,
  readId: string | undefined,
  canvas: { bg: string; text: string },
) {
  const companion = useCompanionPanel(bookId, readId, canvas);
  const [word, setWord] = useState<string | null>(null);
  const open = (text?: string) =>
    text && isDefinable(text) ? setWord(text) : companion.open(text);
  const panel = word ? (
    // Its own key: the Ask panel that "More about this word" opens is a new dialog, so focus moves into it.
    <SidePanel key="dictionary" title="Dictionary" onClose={() => setWord(null)} canvas={canvas}>
      <DictionaryPanel
        key={word}
        text={word}
        onMore={() => {
          setWord(null);
          companion.open(word);
        }}
      />
    </SidePanel>
  ) : (
    companion.panel
  );
  return { open, panel };
}
