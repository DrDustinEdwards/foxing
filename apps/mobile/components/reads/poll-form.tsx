// The one poll form: what the choices are, how people vote, and when it closes.
import { useCreatePoll } from "@foxing/client";
import {
  MAX_POLL_OPTIONS,
  POLL_HELP,
  POLL_KINDS,
  POLL_VOTING,
  type PollDraft,
  pollInputFrom,
} from "@foxing/client/talk-forms";
import { useState } from "react";
import { View } from "react-native";
import { BookSearch } from "@/components/reads/book-search";
import { Choice, Line, TextField, whenText } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { FormSheet } from "@/components/ui/form-sheet";
import { MomentField } from "@/components/ui/moment-field";

const at = <T,>(list: T[], i: number, value: T) => list.map((was, j) => (j === i ? value : was));

export function PollForm({
  readId,
  club,
  onDone,
}: {
  readId: string;
  /** In a book club the winning book starts the club's next read. */
  club: boolean;
  onDone: () => void;
}) {
  const create = useCreatePoll();
  const [draft, setDraft] = useState<PollDraft>({
    title: "",
    kind: club ? "books" : "text",
    voting: "single",
    books: [],
    texts: ["", ""],
    dates: [null, null],
    most: 2,
    closesAt: null,
  });
  const [problem, setProblem] = useState<string | null>(null);
  const edit = (change: Partial<PollDraft>) => setDraft((d) => ({ ...d, ...change }));
  const { kind, voting, books, texts, dates } = draft;

  async function save() {
    const input = pollInputFrom(draft, whenText);
    if (typeof input === "string") return setProblem(input);
    setProblem(null);
    if (await create.run({ readId, ...input })) onDone();
  }

  return (
    <FormSheet
      title="New poll"
      action="Create poll"
      busy={create.pending}
      error={problem ?? create.error}
      onClose={onDone}
      onSave={() => void save()}
    >
      <TextField
        label="Poll question"
        maxLength={240}
        value={draft.title}
        onChangeText={(title) => edit({ title })}
      />
      <Choice
        label="What are the choices?"
        options={POLL_KINDS}
        value={kind}
        onChange={(next) => edit({ kind: next })}
      />
      {kind === "books" ? (
        <View style={{ gap: 10 }}>
          {books.map((b) => (
            <View key={b.id} className="flex-row items-center justify-between" style={{ gap: 8 }}>
              <Line tone="strong" size={14} style={{ flex: 1 }}>
                {b.title}
              </Line>
              <Button
                quiet
                label="Remove"
                accessibilityLabel={`Remove ${b.title}`}
                onPress={() => edit({ books: books.filter((x) => x.id !== b.id) })}
              />
            </View>
          ))}
          {books.length < MAX_POLL_OPTIONS ? (
            <BookSearch
              label={books.length === 0 ? "Add a book" : "Add another book"}
              help={club ? POLL_HELP.books : "Each one you pick is a choice."}
              onPick={(b) =>
                books.some((x) => x.id === b.id) ? undefined : edit({ books: [...books, b] })
              }
            />
          ) : null}
        </View>
      ) : null}
      {kind === "text" ? (
        <View style={{ gap: 10 }}>
          {texts.map((text, i) => (
            <TextField
              key={i}
              label={`Option ${i + 1}`}
              maxLength={240}
              value={text}
              onChangeText={(typed) => edit({ texts: at(texts, i, typed) })}
            />
          ))}
          {texts.length < MAX_POLL_OPTIONS ? (
            <Button quiet label="Add option" onPress={() => edit({ texts: [...texts, ""] })} />
          ) : null}
        </View>
      ) : null}
      {kind === "dates" ? (
        <View style={{ gap: 10 }}>
          {dates.map((date, i) => (
            <MomentField
              key={i}
              label={`Date ${i + 1}`}
              optional
              value={date}
              onChange={(chosen) => edit({ dates: at(dates, i, chosen) })}
            />
          ))}
          {dates.length < MAX_POLL_OPTIONS ? (
            <Button quiet label="Add date" onPress={() => edit({ dates: [...dates, null] })} />
          ) : null}
        </View>
      ) : null}
      {kind === "yesno" ? null : (
        <View style={{ gap: 6 }}>
          <Choice
            label="How do people vote?"
            options={POLL_VOTING}
            value={voting}
            onChange={(next) => edit({ voting: next })}
          />
          {voting === "irv" ? (
            <Line tone="dim" size={12}>
              {POLL_HELP.ranked}
            </Line>
          ) : null}
          {voting === "several" ? (
            <TextField
              label="How many can each person pick?"
              short
              keyboardType="number-pad"
              maxLength={2}
              value={draft.most ? String(draft.most) : ""}
              onChangeText={(typed) => edit({ most: Number(typed.replace(/\D/g, "")) })}
            />
          ) : null}
        </View>
      )}
      <MomentField
        label="Closes (optional)"
        help={POLL_HELP.closes}
        optional
        value={draft.closesAt}
        onChange={(closesAt) => edit({ closesAt })}
      />
    </FormSheet>
  );
}
