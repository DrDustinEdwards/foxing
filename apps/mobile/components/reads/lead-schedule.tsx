// Which of the book's chapters are in the read, when each opens, and the intro a reader sees when it does. A chapter that has opened
// stays as it is; the server holds that rule and this screen only shows it.
import {
  useBookChapters,
  useChapterPage,
  useSetSchedule,
  useUpdateReadChapter,
} from "@foxing/client";
import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Check, Line, Problem, confirmAct, useNow, whenText } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import { inputStyle } from "@/components/ui/form-field";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { type LeaderPage, momentFrom, momentText } from "@/lib/read-form";

function IntroEditor({
  readId,
  chapterId,
  title,
  saved,
  onSaved,
}: {
  readId: string;
  chapterId: string;
  title: string;
  /** What this screen last saved; until it has, the chapter's own page holds the intro. */
  saved: string | undefined;
  onSaved: (intro: string) => void;
}) {
  const colors = useColors();
  const chapter = useChapterPage(readId, chapterId);
  const update = useUpdateReadChapter();
  const [typed, setTyped] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (saved === undefined && chapter.isPending) return <Line tone="dim">Loading...</Line>;
  if (saved === undefined && !chapter.data)
    return <Problem error="The intro did not load. Pull down to try again." />;

  async function save() {
    setDone(false);
    const intro = (typed ?? "").trim();
    const answer = await update.run({ readId, chapterId, intro: intro || null });
    if (!answer) return;
    onSaved(answer.intro ?? "");
    setTyped(null);
    setDone(true);
  }

  return (
    <View style={{ gap: 8 }}>
      <TextInput
        multiline
        maxLength={5000}
        value={typed ?? saved ?? chapter.data?.intro ?? ""}
        onChangeText={(text) => {
          setDone(false);
          setTyped(text);
        }}
        accessibilityLabel={`Intro to ${title}`}
        placeholder="What to look for in this chapter. Readers see it when the chapter opens."
        placeholderTextColor={colors.textTertiary}
        style={[inputStyle(colors), { height: 130, textAlignVertical: "top" }]}
      />
      <View className="flex-row items-center" style={{ gap: 12 }}>
        <Button
          label={update.pending ? "Saving..." : "Save intro"}
          quiet
          disabled={update.pending || typed === null}
          onPress={() => void save()}
        />
        {done ? <Line tone="dim">Saved.</Line> : null}
      </View>
      <Problem error={update.error} />
    </View>
  );
}

type Props = { page: LeaderPage; isLeader: boolean };

export function LeadSchedule(props: Props) {
  const bookId = props.page.read.book?.id;
  if (!bookId)
    return <Line size={15}>Choose the read's book under Details, then set its chapters.</Line>;
  // A new book is a new list: nothing ticked or typed for the old one carries over.
  return <Chapters key={bookId} {...props} bookId={bookId} />;
}

/** What the leader changed and has not saved, for one chapter: in or out of the read, and the date field's text. */
type Edit = { on?: boolean; at?: string };

function Chapters({ page, isLeader, bookId }: Props & { bookId: string }) {
  const colors = useColors();
  const { read, chapters, leading } = page;
  const now = useNow();
  const book = useBookChapters(bookId);
  const schedule = useSetSchedule();
  const [edits, setEdits] = useState(new Map<string, Edit>());
  const [openIntros, setOpenIntros] = useState(new Set<string>());
  const [savedIntros, setSavedIntros] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // After a save the edits stay on screen until the read's own list arrives, then give way to it.
  const [savedOver, setSavedOver] = useState<typeof chapters | null>(null);
  if (savedOver && savedOver !== chapters) {
    setSavedOver(null);
    setEdits(new Map());
  }

  const inRead = new Map(chapters.map((c) => [c.chapterId, c]));
  const facts = new Map(leading.chapters.map((c) => [c.chapterId, c]));
  const hasIntro = (id: string) =>
    id in savedIntros ? !!savedIntros[id] : !!facts.get(id)?.hasIntro;
  const over = !!(read.finishedAt ?? read.cancelledAt); // codespell:ignore
  // Until the book's list arrives there are only the read's own chapters to show.
  const rows = (
    book.data?.chapters ?? chapters.map((c) => ({ id: c.chapterId, title: c.title, isBody: true }))
  ).map((c) => {
    const was = inRead.get(c.id);
    const edit = edits.get(c.id);
    // The server's rule: once published, a chapter whose date has passed has opened, ready or not.
    const opened =
      !!was && !!read.publishedAt && (read.selfPaced || (was.opensAt ?? Infinity) <= now);
    return {
      id: c.id,
      title: c.title,
      was,
      opened,
      // A read with no chapters yet starts with the book's body chapters ticked.
      on: edit?.on ?? (chapters.length === 0 ? c.isBody : !!was),
      at: edit?.at ?? momentText(was?.opensAt ?? null),
    };
  });
  const picked = rows.filter((r) => r.on);
  const undated = read.selfPaced ? 0 : picked.filter((r) => !r.at.trim()).length;
  const busy = schedule.pending || !book.data;

  const change = (id: string, edit: Edit) => {
    setSaved(false);
    setEdits(new Map(edits).set(id, { ...edits.get(id), ...edit }));
  };

  async function save(byPace: boolean) {
    setProblem(null);
    setSaved(false);
    const dated = picked.map((r) => ({ chapterId: r.id, opensAt: momentFrom(r.at) }));
    if (!byPace && dated.some((c) => Number.isNaN(c.opensAt))) {
      setProblem(
        "One of the dates is not a date. Write each as YYYY-MM-DD HH:MM, like 2027-01-15 06:00, and save again.",
      );
      return;
    }
    const input = byPace ? { chapterIds: picked.map((r) => r.id) } : { chapters: dated };
    if (!(await schedule.run({ readId: read.id, ...input }))) return;
    setSavedOver(chapters);
    setSaved(true);
    const kept = new Set(picked.map((r) => r.id));
    setSavedIntros(Object.fromEntries(Object.entries(savedIntros).filter(([id]) => kept.has(id))));
  }

  const repace = () =>
    read.publishedAt
      ? confirmAct({
          title: "Set every date again from the pace?",
          body: [
            "Every chapter that has not opened gets a new date, counted from the read's first day.",
            "Dates you set by hand, and a pause, are replaced. A chapter whose new date has passed opens at once.",
          ],
          action: "Set the dates",
          cancelLabel: "Keep the dates",
          perform: () => void save(true),
        })
      : void save(true);

  return (
    <View style={{ gap: 14 }}>
      <Line>
        Tick the chapters in the read.{" "}
        {read.selfPaced
          ? "This read is self-paced: every chapter is open from the day it is published."
          : "Dates are on your clock, written YYYY-MM-DD HH:MM on a 24-hour clock; each reader sees them on theirs."}
      </Line>
      {book.isError ? (
        <Problem error="The book's chapters did not load. Pull down to try again." />
      ) : null}
      {book.isPending ? <Line tone="dim">Loading the book's chapters...</Line> : null}
      {rows.map(({ id, title, was, opened, on, at }) => {
        const fact = facts.get(id);
        const introOpen = openIntros.has(id);
        return (
          <View
            key={id}
            className="border-b border-border-subtle-light dark:border-border-subtle-dark"
            style={{ gap: 6, paddingBottom: 10 }}
          >
            <Check
              label={title}
              on={on}
              disabled={opened || over || busy}
              onChange={(next) => change(id, { on: next })}
            />
            {opened ? (
              <Line tone="dim">Opened{was?.opensAt ? ` ${whenText(was.opensAt)}` : ""}</Line>
            ) : on && !read.selfPaced ? (
              <TextInput
                value={at}
                onChangeText={(text) => change(id, { at: text })}
                editable={!over && !busy}
                accessibilityLabel={`${title} opens`}
                accessibilityHint="Year, month, day, then hour and minute"
                placeholder="YYYY-MM-DD HH:MM"
                placeholderTextColor={colors.textTertiary}
                keyboardType="numbers-and-punctuation"
                maxLength={16}
                style={[inputStyle(colors), { width: "62%" }]}
              />
            ) : null}
            {was && !on && hasIntro(id) ? (
              <Line tone="crit">Its intro is deleted when you save.</Line>
            ) : null}
            {was ? (
              <View className="flex-row flex-wrap items-center" style={{ gap: 12 }}>
                <Text
                  accessibilityRole="button"
                  accessibilityState={{ expanded: introOpen }}
                  accessibilityLabel={`${hasIntro(id) ? "Edit" : "Write"} the intro to ${title}`}
                  onPress={() => {
                    const next = new Set(openIntros);
                    if (!next.delete(id)) next.add(id);
                    setOpenIntros(next);
                  }}
                  style={{
                    fontFamily: Fonts.uiMedium,
                    fontSize: 14,
                    color: colors.brandText,
                    paddingVertical: 6,
                  }}
                >
                  {hasIntro(id) ? "Edit intro" : "Write intro"}
                </Text>
                {fact && !fact.isReady ? (
                  <Line tone="crit">Its text is not ready: it opens when it is.</Line>
                ) : null}
                {fact?.finishedCount ? <Line tone="dim">{fact.finishedCount} finished</Line> : null}
              </View>
            ) : null}
            {introOpen ? (
              <IntroEditor
                readId={read.id}
                chapterId={id}
                title={title}
                saved={savedIntros[id]}
                onSaved={(intro) => setSavedIntros({ ...savedIntros, [id]: intro })}
              />
            ) : null}
          </View>
        );
      })}
      {undated > 0 ? (
        <Line tone="crit">
          {undated} {undated === 1 ? "chapter has" : "chapters have"} no date and will not open
          until {undated === 1 ? "it has" : "they have"} one.
        </Line>
      ) : null}
      {over ? null : (
        <View className="flex-row flex-wrap items-center" style={{ gap: 10 }}>
          <Button
            label={schedule.pending ? "Saving..." : "Save the schedule"}
            disabled={busy}
            onPress={() => void save(false)}
          />
          {read.selfPaced ? null : (
            <Button
              label="Set the dates from the pace"
              quiet
              disabled={busy || !read.startsOn}
              onPress={repace}
            />
          )}
          {saved ? <Line tone="dim">Saved.</Line> : null}
        </View>
      )}
      {read.selfPaced || read.startsOn || over ? null : (
        <Line tone="dim">
          {isLeader
            ? "To set dates from the pace, give the read its first day under Details."
            : "The leader has not given the read its first day yet, so dates are set by hand."}
        </Line>
      )}
      <Problem error={problem ?? schedule.error} />
    </View>
  );
}
