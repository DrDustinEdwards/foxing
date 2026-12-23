import { keys } from "@foxing/client";
import type * as W from "@foxing/types";
import type { InfiniteData } from "@tanstack/react-query";
import { BookmarkSimple, Eye, EyeSlash, Plus, ShareNetwork, Trash } from "phosphor-react-native";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, View } from "react-native";
import { BackHeader } from "@/components/ui/back-header";
import { CARD } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { confirmRemove, Line, TextField } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";
import { Pill } from "@/components/ui/pill";
import { usePull } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { queryClient, queueWrite } from "@/lib/api";
import { queuedNote, useAllMyNotes } from "@/lib/reader-data";
import { relativeTime } from "@/lib/relative-time";
import { shareText } from "@/lib/share-file";
import { clientId } from "@/lib/sync-queue";

type Entry = W.MyNotesPage["notes"][number];

const AUDIENCE: Record<W.NoteVisibility, string> = {
  private: "Private",
  friends: "Close friends",
  read: "My read",
  public: "Public",
};

const FILTERS = {
  all: { label: "All", none: "Nothing saved yet.", has: () => true },
  shared: {
    label: "Shared",
    none: "You have not shared an entry.",
    has: (e: Entry) => e.visibility !== "private",
  },
  mine: {
    label: "Only me",
    none: "No private entries.",
    has: (e: Entry) => e.visibility === "private",
  },
};
type Filter = keyof typeof FILTERS;

const TYPES: W.NoteType[] = ["commonplace", "note"];

const passageOf = (e: Entry) => e.quote ?? e.body ?? "";
const noteOf = (e: Entry) => (e.quote ? e.body : null);
const sourceOf = (e: Entry) =>
  e.book
    ? [e.book.title, e.book.author].filter(Boolean).join(" · ")
    : (e.sourceTitle ?? "Unknown book");

// Writes go through the sync queue, so an entry made with no connection is kept and shows at once.
const patchEntries = (fn: (list: Entry[], first: boolean) => Entry[]) =>
  queryClient.setQueryData<InfiniteData<W.MyNotesPage>>(
    keys.myAnnotations(TYPES.join(",")),
    (all) =>
      all
        ? { ...all, pages: all.pages.map((p, i) => ({ ...p, notes: fn(p.notes, i === 0) })) }
        : // Nothing loaded yet (opened with no connection): the entry still shows.
          { pages: [{ notes: fn([], true), nextCursor: null }], pageParams: [null] },
  );

const removeEntry = (id: string) =>
  confirmRemove("entry", true, () => {
    void queueWrite({ resource: "annotation", verb: "delete", id }).then((kept) => {
      if (kept) patchEntries((list) => list.filter((e) => e.id !== id));
    });
  });

export default function CommonplaceScreen() {
  const colors = useColors();
  const query = useAllMyNotes(TYPES);
  const entries = query.notes;
  const pull = usePull([keys.allMyAnnotations]);
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);

  return (
    <Screen>
      <BackHeader title="Commonplace book">
        {entries.length > 0 ? (
          <Pressable
            onPress={() =>
              shareText(
                entries
                  .map((e) =>
                    [passageOf(e), `- ${sourceOf(e)}`, noteOf(e) && `Note: ${noteOf(e)}`]
                      .filter(Boolean)
                      .join("\n"),
                  )
                  .join("\n\n"),
              )
            }
            hitSlop={10}
            className="p-2"
            accessibilityRole="button"
            accessibilityLabel="Share all"
          >
            <ShareNetwork color={colors.textSecondary} size={20} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => setAdding(true)}
          hitSlop={10}
          className="p-2"
          accessibilityRole="button"
          accessibilityLabel="Add entry"
        >
          <Plus color={colors.brandUi} size={22} weight="bold" />
        </Pressable>
      </BackHeader>

      <View className="flex-row gap-2 px-4 pb-3">
        {(Object.keys(FILTERS) as Filter[]).map((f) => (
          <Pill
            key={f}
            label={FILTERS[f].label}
            active={filter === f}
            onPress={() => setFilter(f)}
          />
        ))}
      </View>

      {query.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : !query.data ? (
        <ErrorState query={query} />
      ) : (
        <FlatList
          data={entries.filter(FILTERS[filter].has)}
          keyExtractor={(e) => e.id}
          renderItem={({ item }) => <EntryCard e={item} />}
          contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 48, gap: 12 }}
          refreshControl={pull}
          ListEmptyComponent={
            <EmptyState
              icon={<BookmarkSimple color={colors.brandSubtleText} size={28} />}
              title={FILTERS[filter].none}
            />
          }
        />
      )}
      {adding ? <AddEntry onClose={() => setAdding(false)} /> : null}
    </Screen>
  );
}

function EntryCard({ e }: { e: Entry }) {
  const colors = useColors();
  const Audience = e.visibility === "private" ? EyeSlash : Eye;
  return (
    <View className={`${CARD} p-4`} style={{ gap: 6 }}>
      <Line tone="strong" size={16} style={{ fontFamily: Fonts.bodyItalic, lineHeight: 24 }}>
        {passageOf(e)}
      </Line>
      <Line tone="dim" size={12}>
        {sourceOf(e)}
      </Line>
      {noteOf(e) ? <Line style={{ fontFamily: Fonts.body }}>{noteOf(e)}</Line> : null}
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center" style={{ gap: 6 }}>
          <Audience
            color={e.visibility === "private" ? colors.textTertiary : colors.info}
            size={14}
          />
          <Line tone="dim" size={11}>
            {AUDIENCE[e.visibility]} · {relativeTime(e.createdAt)}
          </Line>
        </View>
        <Pressable
          onPress={() => removeEntry(e.id)}
          hitSlop={12}
          className="p-1"
          accessibilityRole="button"
          accessibilityLabel={`Delete the entry: ${passageOf(e).slice(0, 40)}`}
        >
          <Trash color={colors.textTertiary} size={16} />
        </Pressable>
      </View>
    </View>
  );
}

/** A passage from outside Foxing: the reader's own, and never shared. */
function AddEntry({ onClose }: { onClose: () => void }) {
  const [passage, setPassage] = useState("");
  const [source, setSource] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    const id = clientId();
    const entry = {
      type: "commonplace" as const,
      bookId: null,
      quote: passage.trim(),
      body: note.trim() || undefined,
      sourceTitle: source.trim() || undefined,
      visibility: "private" as const,
    };
    const kept = await queueWrite({ id, resource: "annotation", verb: "create", payload: entry });
    if (!kept) return setSaving(false);
    const added = {
      ...queuedNote(id, entry),
      book: null,
      chapterTitle: null,
      sourceTitle: entry.sourceTitle ?? null,
    };
    patchEntries((list, first) => (first ? [added, ...list] : list));
    onClose();
  }

  return (
    <FormSheet
      title="Save a passage"
      action="Save"
      busy={saving}
      disabled={!passage.trim()}
      error={null}
      onClose={onClose}
      onSave={() => void save()}
    >
      <TextField
        label="Passage"
        tall={140}
        maxLength={5000}
        value={passage}
        onChangeText={setPassage}
      />
      <TextField
        label="Book title (optional)"
        maxLength={200}
        value={source}
        onChangeText={setSource}
      />
      <TextField
        label="Note (optional)"
        tall={70}
        maxLength={500}
        value={note}
        onChangeText={setNote}
      />
    </FormSheet>
  );
}
