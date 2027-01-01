import { useDeleteAnnotation, useLikeAnnotation, usePinNote, useSaveNote } from "@foxing/client";
import { HELD_WORDS } from "@foxing/client/held-words";
import { personName } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { inputStyle, Line, Problem, confirmRemove, WRITING_MAX } from "@/components/ui/form-parts";
import { ReportButton } from "@/components/safety/report-button";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";
import { clientId } from "@/lib/sync-queue";
import { CARD } from "@/components/ui/card";
import { SpoilerGate } from "@/components/ui/spoiler-gate";

// The notes on a chapter's page: the leaders' and the group's, each followed by its answers. A seat likes and answers; the people
// leading pin a note and take one down; a note's own writer deletes it.

export type NotePlace = {
  readId: string;
  bookId: string;
  chapterId: string;
  viewerId: string | null;
  leads: boolean;
  /** The group's talk is open to this reader and they may write in it. */
  canReply: boolean;
};

function Note({ note, place }: { note: W.ReadNote; place: NotePlace }) {
  const colors = useColors();
  const { bookId, viewerId, leads } = place;
  const like = useLikeAnnotation();
  const pin = usePinNote();
  const remove = useDeleteAnnotation();
  const save = useSaveNote();
  const [answer, setAnswer] = useState<string | null>(null);
  const own = note.author?.id === viewerId;
  const error = like.error ?? pin.error ?? remove.error ?? save.error;
  const act = (label: string, onPress: () => void, pressed?: boolean) => (
    <Text
      accessibilityRole="button"
      accessibilityState={pressed === undefined ? undefined : { selected: pressed }}
      onPress={onPress}
      style={{
        fontFamily: Fonts.uiMedium,
        fontSize: 12,
        lineHeight: 16,
        color: pressed ? colors.brandText : colors.textSecondary,
        // 44 tall with its line.
        paddingVertical: 14,
        paddingRight: 14,
      }}
    >
      {label}
    </Text>
  );

  const post = async () => {
    const body = answer?.trim();
    if (!body) return;
    const saved = await save.run({
      id: clientId(),
      type: "comment",
      bookId,
      chapterId: place.chapterId,
      parentId: note.parentId ?? note.id,
      body,
      visibility: "read",
      readId: place.readId,
    });
    // What was typed while this one was on its way stays.
    if (saved) setAnswer((now) => (now === answer ? null : now));
  };

  return (
    <View className={`${CARD} p-3 mb-2`} style={{ marginLeft: note.parentId ? 20 : 0 }}>
      <SpoilerGate covers={note.containsSpoilers && !own} body={null}>
        {note.quote ? (
          <Text
            style={{
              fontFamily: Fonts.bookItalic,
              fontSize: 14,
              lineHeight: 20,
              color: colors.textSecondary,
              backgroundColor: colors.fill,
              borderRadius: Radius,
              padding: 10,
              marginBottom: 6,
            }}
          >
            {note.quote}
          </Text>
        ) : null}
        {note.body ? (
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 15,
              lineHeight: 22,
              color: colors.textPrimary,
            }}
          >
            {note.body}
          </Text>
        ) : null}
      </SpoilerGate>
      <Text
        style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary, marginTop: 4 }}
      >
        {note.isPinned ? "Pinned · " : ""}
        {own ? "You" : personName(note.author)}
      </Text>
      {note.held ? <Line tone="dim">{HELD_WORDS}</Line> : null}
      <View className="flex-row flex-wrap items-center">
        {own
          ? null
          : act(
              note.likeCount > 0 ? `Like · ${note.likeCount}` : "Like",
              () => like.fire({ bookId, id: note.id, on: !note.likedByMe }),
              note.likedByMe,
            )}
        {place.canReply
          ? act(answer === null ? "Answer" : "Cancel", () => setAnswer(answer === null ? "" : null))
          : null}
        {leads && !note.parentId
          ? act(note.isPinned ? "Unpin" : "Pin", () =>
              pin.fire({ bookId, id: note.id, on: !note.isPinned }),
            )
          : null}
        {own || leads
          ? act(own ? "Delete" : "Take down", () =>
              confirmRemove("note", own, () => remove.fire({ bookId, id: note.id })),
            )
          : null}
        <ReportButton person={note.author} targetType="annotation" targetId={note.id} />
      </View>
      {answer !== null ? (
        <View style={{ gap: 8 }}>
          <TextInput
            value={answer}
            onChangeText={setAnswer}
            multiline
            maxLength={WRITING_MAX}
            accessibilityLabel="Your answer"
            placeholder="Your answer"
            placeholderTextColor={colors.textSecondary}
            style={inputStyle(colors)}
          />
          <Button
            label="Post answer"
            disabled={save.pending || !answer.trim()}
            onPress={() => void post()}
          />
        </View>
      ) : null}
      <Problem error={error} />
    </View>
  );
}

export function NoteList({ notes, place }: { notes: W.ReadNote[]; place: NotePlace }) {
  return notes.map((n) => <Note key={n.id} note={n} place={place} />);
}
