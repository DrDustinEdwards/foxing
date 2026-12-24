// A book club's shelf: the books it wants to read, books that fit its members, its goal, its record, and what is coming up.
import {
  useAddWanted,
  useClubShelf,
  useWantList,
  type WantListProps,
} from "@foxing/client/book-clubs";
import type { PickedBook } from "@foxing/client/read-form";
import { personName } from "@foxing/client/read-words";
import { pollFromWanted } from "@foxing/client/talk-forms";
import { bestWords, COMING_UP, goalWords, recordWords } from "@foxing/client/talk-words";
import type { BookRef } from "@foxing/types";
import { useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { BookSearch } from "@/components/reads/book-search";
import { Line, Problem, TextField, dayText } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { FormSheet } from "@/components/ui/form-sheet";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { bookPath } from "@/lib/book-path";
import { ErrorState } from "@/components/ui/error-state";
import { ProgressBar } from "@/components/ui/progress-bar";

const LABEL = { marginTop: 24, marginBottom: 10 };

/** A book with what is said of it, and a button of its own. */
function ShelfBook({
  book,
  about,
  by,
  children,
}: {
  book: BookRef;
  about?: string | null;
  by: string;
  children?: ReactNode;
}) {
  const router = useRouter();
  return (
    <View className="flex-row" style={{ gap: 12, marginBottom: 12 }}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${book.title} by ${book.author}`}
        onPress={() => router.push(bookPath(book))}
      >
        <CoverBox uri={book.coverUrl} width={44} height={66} radius={4} iconSize={16} />
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <Line tone="strong" size={14}>
          {book.title}
          <Line tone="dim" size={14}>{` by ${book.author}`}</Line>
        </Line>
        {about ? <Line size={14}>{about}</Line> : null}
        <Line tone="dim">{by}</Line>
        {children}
      </View>
    </View>
  );
}

function SuggestSheet({ clubId, onClose }: { clubId: string; onClose: () => void }) {
  const add = useAddWanted();
  const [book, setBook] = useState<PickedBook | null>(null);
  const [pitch, setPitch] = useState("");
  return (
    <FormSheet
      title="Suggest a book"
      action="Add to the list"
      busy={add.pending}
      disabled={!book}
      error={add.error}
      onClose={onClose}
      onSave={() =>
        void add
          .run({ clubId, bookId: book!.id, pitch: pitch.trim() || undefined })
          .then((added) => added && onClose())
      }
    >
      {book ? (
        <>
          <Line tone="strong" size={15}>
            {book.title} by {book.author}
          </Line>
          <TextField
            label="Why this one?"
            tall={80}
            maxLength={500}
            value={pitch}
            onChangeText={setPitch}
          />
        </>
      ) : (
        <BookSearch label="Book" help="The club votes on what it reads next." onPick={setBook} />
      )}
    </FormSheet>
  );
}

/** The want list with its poll button, and the books that fit the club. */
export function ClubWantList({ clubId, canWrite, canPoll }: WantListProps) {
  const { list, add, remove, poll } = useWantList(clubId);
  const [suggesting, setSuggesting] = useState(false);
  if (!list.data) return list.error ? <ErrorState query={list} /> : null;
  const { want, suggestions } = list.data;

  return (
    <View>
      <Title size={32} style={LABEL}>
        Books we want to read
      </Title>
      {want.length === 0 ? (
        <Line style={{ marginBottom: 10 }}>Nothing yet. Suggest the first one.</Line>
      ) : null}
      {want.map((w) => (
        <ShelfBook
          key={w.book.id}
          book={w.book}
          about={w.pitch}
          by={`Suggested by ${personName(w.addedBy)}`}
        >
          {w.canRemove ? (
            <Button
              label="Take off"
              quiet
              accessibilityLabel={`Take off: ${w.book.title}`}
              disabled={remove.pending}
              onPress={() => remove.fire({ clubId, bookId: w.book.id })}
            />
          ) : null}
        </ShelfBook>
      ))}
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        {canWrite ? (
          <Button label="Suggest a book" quiet onPress={() => setSuggesting(true)} />
        ) : null}
        {want.length >= 2 && canPoll ? (
          <Button
            label={poll.pending ? "Making the poll…" : "Make a poll from these"}
            quiet
            disabled={poll.pending}
            onPress={() => poll.fire({ readId: clubId, ...pollFromWanted(want) })}
          />
        ) : null}
      </View>
      <Problem error={poll.error ?? remove.error} />
      {suggestions.length > 0 ? (
        <>
          <Title size={32} style={LABEL}>
            Books that fit this club
          </Title>
          {suggestions.map((s) => (
            <ShelfBook key={s.book.id} book={s.book} by={s.reason}>
              {canWrite ? (
                <Button
                  label="Add to the list"
                  quiet
                  accessibilityLabel={`Add to the list: ${s.book.title}`}
                  disabled={add.pending}
                  onPress={() => add.fire({ clubId, bookId: s.book.id })}
                />
              ) : null}
            </ShelfBook>
          ))}
          <Problem error={add.error} />
        </>
      ) : null}
      {suggesting ? <SuggestSheet clubId={clubId} onClose={() => setSuggesting(false)} /> : null}
    </View>
  );
}

/** The goal for the year, what is coming up, and the club's record. */
export function ClubRecord({ clubId }: { clubId: string }) {
  const colors = useColors();
  const router = useRouter();
  const shelf = useClubShelf(clubId);
  if (!shelf.data) return shelf.error ? <ErrorState query={shelf} /> : null;
  const { goal, comingUp, record } = shelf.data;
  const openRead = (id: string) => router.push(`/reads/${id}`);

  return (
    <View>
      {goal ? (
        <>
          <Title size={32} style={LABEL}>
            Our goal
          </Title>
          <Line size={14}>{goalWords(goal)}</Line>
          <View style={{ marginTop: 8 }}>
            <ProgressBar ratio={goal.finished / goal.books} />
          </View>
        </>
      ) : null}
      {comingUp.length > 0 ? (
        <>
          <Title size={32} style={LABEL}>
            Coming up
          </Title>
          {comingUp.map((e) => (
            <Line
              key={`${e.kind}${e.at}${e.title}`}
              size={14}
              style={{ paddingVertical: 4 }}
              onPress={e.readSlug ? () => openRead(e.readSlug!) : undefined}
            >
              {dayText(e.at)}
              {` · ${COMING_UP[e.kind]}: `}
              <Line size={14} style={e.readSlug ? { color: colors.brandText } : undefined}>
                {e.title}
              </Line>
            </Line>
          ))}
        </>
      ) : null}
      {record.books.length > 0 ? (
        <>
          <Title size={32} style={LABEL}>
            Club record
          </Title>
          <Line size={14}>{recordWords(record)}</Line>
          {record.best.length > 0 ? (
            <Line tone="dim" style={{ marginTop: 8 }}>
              Rated best
            </Line>
          ) : null}
          {record.best.map((b) => (
            <Line
              key={b.read.id}
              size={14}
              style={{ paddingVertical: 4 }}
              onPress={() => openRead(b.read.id)}
            >
              <Line size={14} style={{ color: colors.brandText }}>
                {b.book.title}
              </Line>
              {` · ${bestWords(b)}`}
            </Line>
          ))}
        </>
      ) : null}
    </View>
  );
}
