import { keys, useDeleteAnnotation, useMyAnnotations, useUpdateAnnotation } from "@foxing/client";
import type { MyNotesPage } from "@foxing/types";
import { useRouter } from "expo-router";
import { Highlighter, PencilSimple, ShareNetwork, Trash } from "phosphor-react-native";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Switch, View } from "react-native";
import { encodeLocator } from "@/components/reader/readium-helpers";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import {
  confirmRemove,
  dayText,
  Line,
  Problem,
  ShowMore,
  TextField,
} from "@/components/ui/form-parts";
import { usePull } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { highlightSwatch, useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

type Entry = MyNotesPage["notes"][number];

/** Every highlight the reader has made, newest first, with its note, who sees it, and its quote card. */
export default function HighlightsScreen() {
  const colors = useColors();
  const query = useMyAnnotations(["highlight"]);
  const pull = usePull([keys.allMyAnnotations]);
  return (
    <Screen>
      <BackHeader title="Highlights" />
      {query.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : !query.data ? (
        <ErrorState query={query} />
      ) : (
        <FlatList
          data={query.data.pages.flatMap((p) => p.notes)}
          keyExtractor={(h) => h.id}
          renderItem={({ item }) => <Highlight h={item} />}
          contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 48, gap: 12 }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          refreshControl={pull}
          onEndReached={() => {
            if (query.hasNextPage && !query.isFetching) void query.fetchNextPage();
          }}
          ListEmptyComponent={
            <EmptyState
              icon={<Highlighter color={colors.brandSubtleText} size={28} />}
              title="No highlights yet."
              body="Hold a passage in a book to highlight it."
            />
          }
          ListFooterComponent={<ShowMore list={query} />}
        />
      )}
    </Screen>
  );
}

function Highlight({ h }: { h: Entry }) {
  const colors = useColors();
  const router = useRouter();
  const update = useUpdateAnnotation();
  const remove = useDeleteAnnotation();
  const [draft, setDraft] = useState<string | null>(null);
  const { id, bookId, book } = h;
  const quote = h.quote ?? "";
  const start = quote.slice(0, 40);

  async function saveNote() {
    if (await update.run({ bookId, id, body: draft?.trim() || null })) setDraft(null);
  }

  return (
    <View className={`${CARD} flex-row overflow-hidden`}>
      <View style={{ width: 4, backgroundColor: highlightSwatch(colors, h.color) }} />
      <View style={{ flex: 1, padding: 14, gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={bookId ? "Opens the book at this passage" : undefined}
          disabled={!bookId}
          onPress={() =>
            router.push({
              pathname: "/reader/[id]",
              params: { id: bookId!, ...(h.locator && { at: encodeLocator(h.locator) }) },
            })
          }
          style={{ gap: 4 }}
        >
          <Line tone="strong" size={15} style={{ fontFamily: Fonts.body, lineHeight: 22 }}>
            {quote}
          </Line>
          <Line tone="dim" size={11}>
            {[book?.title ?? h.sourceTitle, book?.author, dayText(h.createdAt)]
              .filter(Boolean)
              .join(" · ")}
          </Line>
        </Pressable>
        {draft === null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={h.body ? `Your note: ${h.body}. Edit it` : "Add a note"}
            onPress={() => setDraft(h.body ?? "")}
            hitSlop={6}
            className="flex-row items-center"
            style={{ gap: 6 }}
          >
            <PencilSimple color={colors.textTertiary} size={13} />
            <Line style={{ flex: 1 }}>{h.body ?? "Add a note"}</Line>
          </Pressable>
        ) : (
          <View style={{ gap: 8 }}>
            <TextField
              label="Your note"
              tall={80}
              autoFocus
              maxLength={4000}
              value={draft}
              onChangeText={setDraft}
            />
            <View className="flex-row" style={{ gap: 8 }}>
              <Button label="Save" disabled={update.pending} onPress={() => void saveNote()} />
              <Button label="Cancel" quiet onPress={() => setDraft(null)} />
            </View>
          </View>
        )}
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center" style={{ gap: 6 }}>
            <Switch
              value={h.visibility === "public"}
              disabled={update.pending}
              onValueChange={(on) =>
                update.fire({ bookId, id, visibility: on ? "public" : "private" })
              }
              trackColor={{ false: colors.bgDisabled, true: colors.toggleOn }}
              accessibilityLabel={`Public: ${start}`}
            />
            <Line tone="dim" size={12}>
              Public
            </Line>
          </View>
          <View className="flex-row items-center" style={{ gap: 20 }}>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: "/quote-card",
                  params: {
                    bookId: bookId ?? "",
                    bookTitle: book?.title ?? h.sourceTitle ?? "",
                    author: book?.author ?? "",
                    passageText: quote,
                  },
                })
              }
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={`Make a quote card: ${start}`}
            >
              <ShareNetwork color={colors.brandText} size={18} />
            </Pressable>
            <Pressable
              onPress={() => confirmRemove("highlight", true, () => remove.fire({ bookId, id }))}
              disabled={remove.pending}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={`Delete the highlight: ${start}`}
            >
              <Trash color={colors.error} size={18} />
            </Pressable>
          </View>
        </View>
        <Problem error={update.error ?? remove.error} />
      </View>
    </View>
  );
}
