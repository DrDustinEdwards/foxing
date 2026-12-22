import { useDeleteAnnotation, useUpdateAnnotation } from "@foxing/client";
import { useAllMyNotes } from "@/lib/reader-data";
import type * as W from "@foxing/types";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  Switch,
  ActivityIndicator,
  Alert,
} from "react-native";
import { Screen } from "@/components/ui/screen";
import { useRouter } from "expo-router";
import { Trash, ShareNetwork, PencilSimple, Check, BookOpen } from "phosphor-react-native";
import { highlightSwatch, useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { BackHeader } from "@/components/ui/back-header";
import { SectionLabel } from "@/components/ui/section-label";

type Entry = W.MyNotesPage["notes"][number];

export default function SavedPassagesScreen() {
  const colors = useColors();
  const router = useRouter();
  const highlights = useAllMyNotes(["highlight"]);
  const rows = useMemo(() => highlights.notes.filter((h) => h.body), [highlights.notes]);
  const loading = highlights.isPending;
  const update = useUpdateAnnotation();
  const del = useDeleteAnnotation();
  // A refused change (Public off a classic, say) is said, and the switch goes back.
  const refused = update.error ?? del.error;
  useEffect(() => {
    if (refused) Alert.alert("Could not save", refused);
  }, [refused]);
  const [editing, setEditing] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");

  const grouped = useMemo(() => {
    const m = new Map<string, Entry[]>();
    for (const r of rows) {
      const key = r.bookId ?? "loose";
      const list = m.get(key) ?? [];
      list.push(r);
      m.set(key, list);
    }
    return Array.from(m.entries(), ([key, entries]) => ({
      key,
      title: entries[0].book?.title ?? entries[0].sourceTitle ?? "Loose pages",
      entries,
    }));
  }, [rows]);

  // Edits patch the cached list at once and roll back if the server refuses them.
  const onTogglePublic = useCallback(
    (entry: Entry) => {
      if (!entry.bookId) return;
      update.fire({
        bookId: entry.bookId,
        id: entry.id,
        visibility: entry.visibility === "public" ? "private" : "public",
      });
    },
    [update],
  );

  const onSaveNote = useCallback(
    (entry: Entry) => {
      setEditing(null);
      if (entry.bookId)
        update.fire({ bookId: entry.bookId, id: entry.id, body: noteDraft.trim() || null });
    },
    [noteDraft, update],
  );

  const onDelete = useCallback(
    (entry: Entry) => {
      Alert.alert("Delete passage?", (entry.quote ?? "").slice(0, 120), [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            if (entry.bookId) del.fire({ bookId: entry.bookId, id: entry.id });
          },
        },
      ]);
    },
    [del],
  );

  return (
    <Screen>
      <BackHeader title="Saved Passages" />

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.brandUi} />
        </View>
      ) : rows.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <BookOpen color={colors.textTertiary} size={28} />
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 14,
              color: colors.textTertiary,
              textAlign: "center",
              marginTop: 12,
            }}
          >
            No saved passages yet.
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
          {grouped.map(({ key, title, entries }) => (
            <View key={key} style={{ marginBottom: 18 }}>
              <SectionLabel style={{ marginBottom: 8 }}>{title}</SectionLabel>
              {entries.map((e) => (
                <View
                  key={e.id}
                  className="flex-row mb-2 rounded-2xl overflow-hidden border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
                >
                  <View style={{ width: 4, backgroundColor: highlightSwatch(colors, e.color) }} />
                  <View style={{ flex: 1, padding: 12 }}>
                    <Text
                      style={{
                        fontFamily: Fonts.bodyItalic,
                        fontSize: 14,
                        color: colors.textPrimary,
                        lineHeight: 21,
                      }}
                    >
                      "{e.quote}"
                    </Text>
                    {editing === e.id ? (
                      <View
                        style={{
                          marginTop: 8,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <TextInput
                          value={noteDraft}
                          onChangeText={setNoteDraft}
                          autoFocus
                          placeholder="Note (optional)"
                          placeholderTextColor={colors.textTertiary}
                          style={{
                            flex: 1,
                            fontFamily: Fonts.body,
                            fontSize: 13,
                            color: colors.textPrimary,
                            backgroundColor: colors.bgBase,
                            borderColor: colors.borderSubtle,
                            borderWidth: 1,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                          }}
                          onSubmitEditing={() => onSaveNote(e)}
                        />
                        <Pressable
                          onPress={() => onSaveNote(e)}
                          accessibilityRole="button"
                          accessibilityLabel="Save note"
                          style={{
                            padding: 8,
                            borderRadius: 8,
                            backgroundColor: colors.brandUi,
                          }}
                        >
                          <Check color={colors.textOnBrand} size={14} weight="bold" />
                        </Pressable>
                      </View>
                    ) : e.body ? (
                      <Pressable
                        onPress={() => {
                          setNoteDraft(e.body ?? "");
                          setEditing(e.id);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Edit note"
                      >
                        <Text
                          style={{
                            fontFamily: Fonts.body,
                            fontSize: 13,
                            color: colors.textSecondary,
                            marginTop: 6,
                            fontStyle: "italic",
                          }}
                        >
                          ✎ {e.body}
                        </Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        onPress={() => {
                          setNoteDraft("");
                          setEditing(e.id);
                        }}
                        hitSlop={4}
                        accessibilityRole="button"
                        accessibilityLabel="Add a note"
                        className="flex-row items-center mt-2"
                        style={{ gap: 4 }}
                      >
                        <PencilSimple color={colors.textTertiary} size={11} />
                        <Text
                          style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textTertiary }}
                        >
                          Add a note
                        </Text>
                      </Pressable>
                    )}
                    <View
                      className="flex-row items-center justify-between"
                      style={{ marginTop: 10 }}
                    >
                      <Text
                        style={{
                          fontFamily: Fonts.mono,
                          fontSize: 10,
                          color: colors.textTertiary,
                        }}
                      >
                        {new Date(e.createdAt).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </Text>
                      <View className="flex-row items-center" style={{ gap: 14 }}>
                        <View className="flex-row items-center gap-1">
                          <Text
                            style={{
                              fontFamily: Fonts.ui,
                              fontSize: 11,
                              color: colors.textTertiary,
                            }}
                          >
                            Public
                          </Text>
                          <Switch
                            value={e.visibility === "public"}
                            onValueChange={() => onTogglePublic(e)}
                            trackColor={{ false: colors.bgDisabled, true: colors.toggleOn }}
                            accessibilityLabel={`Public: ${(e.quote ?? "").slice(0, 40)}`}
                          />
                        </View>
                        <Pressable
                          onPress={() =>
                            router.push({
                              pathname: "/quote-card",
                              params: {
                                type: "quote",
                                bookId: e.bookId ?? "",
                                bookTitle: e.book?.title ?? "",
                                author: e.book?.author ?? "",
                                passageText: e.quote ?? "",
                              },
                            } as never)
                          }
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel="Share as quote card"
                        >
                          <ShareNetwork color={colors.brandText} size={14} />
                        </Pressable>
                        <Pressable
                          onPress={() => onDelete(e)}
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel="Delete passage"
                        >
                          <Trash color={colors.error} size={14} />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}
