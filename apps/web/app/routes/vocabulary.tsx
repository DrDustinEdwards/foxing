import { useDeleteWord, useSetMastered, useVocabulary } from "@foxing/client";
import { views } from "@foxing/core";
import type { VocabularyWord } from "@foxing/types";
import { useState } from "react";
import { PageShell } from "~/components/page-shell";
import { RemoveButton } from "~/components/remove-button";
import { Container, EmptyState, FilterTab, FormError, PageHeader } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/vocabulary";
import { noindexPageMeta } from "~/lib/seo";
import { requireOpen } from "~/lib/open.server";

export function meta() {
  return noindexPageMeta("Vocabulary | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  requireOpen("vocabulary");
  const { db, user } = await requireProfile(context, request);
  return { words: await views.vocabulary(db, user.id) };
}

type Filter = "all" | "learning" | "mastered";

export default function Vocabulary({ loaderData }: Route.ComponentProps) {
  const words = useVocabulary(loaderData.words).data;
  const [filter, setFilter] = useState<Filter>("all");
  const masteredCount = words.filter((w) => w.mastered).length;
  const learningCount = words.length - masteredCount;
  const shown =
    filter === "all"
      ? words
      : words.filter((w) => (filter === "mastered" ? w.mastered : !w.mastered));

  return (
    <PageShell>
      <Container>
        <PageHeader title="Vocabulary" />
        {words.length === 0 ? (
          <EmptyState title="No saved words yet." />
        ) : (
          <div className="cap-stack" data-gap="6">
            <div role="group" aria-label="Filter words" className="cap-cluster" data-gap="3">
              <FilterTab active={filter === "all"} onClick={() => setFilter("all")}>
                All {words.length}
              </FilterTab>
              <FilterTab active={filter === "learning"} onClick={() => setFilter("learning")}>
                To master {learningCount}
              </FilterTab>
              <FilterTab active={filter === "mastered"} onClick={() => setFilter("mastered")}>
                Mastered {masteredCount}
              </FilterTab>
            </div>

            {shown.length === 0 ? (
              <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                {filter === "mastered" ? "No mastered words yet." : "Nothing left to master."}
              </p>
            ) : (
              <ul className="cap-stack" data-gap="4">
                {shown.map((w) => (
                  <WordItem key={w.id} word={w} />
                ))}
              </ul>
            )}
          </div>
        )}
      </Container>
    </PageShell>
  );
}

function WordItem({ word }: { word: VocabularyWord }) {
  const setMastered = useSetMastered();
  const remove = useDeleteWord();

  return (
    <li className="cap-card">
      <div className="fx-baseline-between">
        <h2 className="fx-vocabulary-title">{word.word}</h2>
        <div className="cap-keep cap-cluster" data-gap="3">
          {word.mastered ? <span className="badge">Mastered</span> : null}
          <button
            type="button"
            onClick={() => setMastered.fire({ id: word.id, mastered: !word.mastered })}
            className="fx-text-btn"
            aria-label={`Mastered: ${word.word}`}
            aria-pressed={word.mastered}
          >
            {word.mastered ? "Unmark" : "Mark mastered"}
          </button>
          <RemoveButton
            title={`Remove ${word.word} from your words?`}
            className="fx-text-btn"
            aria-label={`Remove ${word.word}`}
            disabled={remove.pending}
            remove={() => remove.run({ id: word.id })}
          />
        </div>
      </div>
      <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
        {word.definition}
      </p>
      {word.contextSentence ? (
        <p className="italic fx-vocabulary-text">{word.contextSentence}</p>
      ) : null}
      <FormError error={setMastered.error ?? remove.error} />
    </li>
  );
}

export const handle = { hydrate: true };
