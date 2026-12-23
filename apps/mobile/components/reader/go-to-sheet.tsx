import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { useState } from "react";
import { View, Text, Pressable, TextInput, ActivityIndicator } from "react-native";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import {
  BookmarkSimple,
  ClockCounterClockwise,
  ListBullets,
  MapPin,
  NavigationArrow,
  Trash,
} from "phosphor-react-native";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { confirmAct, inputStyle, Line } from "@/components/ui/form-parts";
import { Pill } from "@/components/ui/pill";
import { SectionBlock } from "@/components/ui/section-label";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import type { TocItem } from "@/components/reader/reader-types";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { useBookmarks, useReaderWrites } from "@/lib/reader-data";
import type { PositionEntry } from "@/lib/position-history";
import { relativeTime } from "@/lib/relative-time";

const TABS = [
  { key: "contents", label: "Contents", Icon: ListBullets },
  { key: "location", label: "Location", Icon: NavigationArrow },
  { key: "places", label: "My places", Icon: MapPin },
] as const;

const ROW = "px-3 py-3 border-b border-border-subtle-light dark:border-border-subtle-dark";

/** Mount it only while it is open: the contents, the history, and the percentage are read once. */
export function GoToSheet({
  bookId,
  readId,
  currentProgress,
  loadToc,
  loadHistory,
  onClearHistory,
  onNavigate,
  onNavigateFraction,
  onClose,
}: {
  bookId: string;
  readId: string | null;
  currentProgress: number;
  loadToc: () => TocItem[];
  loadHistory: () => PositionEntry[];
  onClearHistory: () => void;
  onNavigate: (spot: string) => void;
  onNavigateFraction: (fraction: number) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("contents");
  const [toc] = useState(loadToc);
  const [history, setHistory] = useState(() => loadHistory().slice(-20).reverse());
  const { bookmarks, loading } = useBookmarks(bookId, readId);
  const writes = useReaderWrites(bookId);
  const [percent, setPercent] = useState(String(Math.round(currentProgress * 100)));
  const asked = Number.parseFloat(percent);
  const go = (spot: string) => {
    onNavigate(spot);
    onClose();
  };
  const goToPercent = () => {
    if (!(asked >= 0)) return; // an empty field, sent from the keyboard
    onNavigateFraction(Math.min(100, asked) / 100);
    onClose();
  };

  return (
    <SheetScaffold
      visible
      onClose={onClose}
      contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }}
      header={
        <>
          <SheetCloseBar onClose={onClose}>Go to</SheetCloseBar>
          <UnderlineTabs tabs={TABS} active={tab} onChange={setTab} className="px-2 mb-2" />
        </>
      }
    >
      {tab === "contents" ? (
        toc.length === 0 ? (
          <EmptyState
            icon={<ListBullets color={colors.brandUi} size={28} />}
            title="No table of contents"
            body="This book does not come with one."
          />
        ) : (
          toc.map((t, i) => (
            <Pressable
              accessibilityRole="button"
              key={`${i}:${t.spot}`}
              onPress={() => go(t.spot)}
              className={ROW}
              style={{ marginLeft: Math.min(t.depth, 4) * 16 }}
            >
              <Line tone="strong" size={14} numberOfLines={2}>
                {t.label}
              </Line>
            </Pressable>
          ))
        )
      ) : tab === "location" ? (
        <SectionBlock title="Jump to a percentage" inset={0} style={{ marginTop: 12, gap: 12 }}>
          <View className="flex-row items-center" style={{ gap: 8 }}>
            <TextInput
              value={percent}
              onChangeText={setPercent}
              onSubmitEditing={goToPercent}
              accessibilityLabel="Percentage"
              keyboardType="number-pad"
              maxLength={3}
              style={[
                inputStyle(colors),
                { flex: 1, fontFamily: Fonts.mono, fontSize: 18, textAlign: "center" },
              ]}
            />
            <Line tone="dim">%</Line>
            <Button label="Go" disabled={!(asked >= 0)} onPress={goToPercent} />
          </View>
          <View className="flex-row flex-wrap" style={{ gap: 8 }}>
            {[0, 10, 25, 50, 75, 90].map((p) => (
              <Pill
                key={p}
                label={`${p}%`}
                active={asked === p}
                onPress={() => setPercent(String(p))}
              />
            ))}
          </View>
          <Line tone="dim">You are at {Math.round(currentProgress * 100)}%.</Line>
        </SectionBlock>
      ) : (
        <>
          <SectionBlock title="Bookmarks" inset={4}>
            {loading ? (
              <ActivityIndicator color={colors.brandUi} />
            ) : bookmarks.length === 0 ? (
              <EmptyState
                icon={<BookmarkSimple color={colors.brandUi} size={28} />}
                title="No bookmarks yet"
                body="The bookmark at the top of the page saves your place."
              />
            ) : (
              bookmarks.map((b) => (
                <View key={b.id} className={`${CARD} flex-row items-center mb-2`}>
                  <Pressable
                    onPress={() => go(b.spot)}
                    className="flex-row items-center p-3"
                    style={{ flex: 1, gap: 10 }}
                    accessibilityRole="button"
                  >
                    <BookmarkSimple color={colors.brandUi} size={16} weight="fill" />
                    <Line tone="strong" size={14} style={{ flex: 1 }} numberOfLines={2}>
                      {b.name ?? "Bookmark"}
                    </Line>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      confirmAct({
                        title: "Delete this bookmark?",
                        body: [b.name ?? "Bookmark"],
                        action: "Delete",
                        cancelLabel: "Keep it",
                        destructive: true,
                        perform: () => writes.removeAnnotation(b.id),
                      })
                    }
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${b.name ?? "bookmark"}`}
                    style={{ padding: 12 }}
                  >
                    <Trash color={colors.textTertiary} size={16} />
                  </Pressable>
                </View>
              ))
            )}
          </SectionBlock>
          <SectionBlock title="Recent" inset={4}>
            {history.length === 0 ? (
              <EmptyState
                icon={<ClockCounterClockwise color={colors.brandUi} size={28} />}
                title="Nowhere yet"
                body="The places you read in this book show here."
              />
            ) : (
              <>
                {history.map((e, i) => (
                  <Pressable
                    key={`${i}:${e.spot}`}
                    onPress={() => go(e.spot)}
                    accessibilityRole="button"
                    className={ROW}
                  >
                    <Text
                      style={{
                        fontFamily: Fonts.uiMedium,
                        fontSize: 14,
                        color: colors.textPrimary,
                      }}
                      numberOfLines={1}
                    >
                      {e.chapter || "A chapter with no title"}
                    </Text>
                    <Line tone="dim" size={12}>
                      {Math.round(e.progress * 100)}% · {relativeTime(e.timestamp)}
                    </Line>
                  </Pressable>
                ))}
                <View style={{ marginTop: 12 }}>
                  <Button
                    quiet
                    label="Clear history"
                    onPress={() =>
                      confirmAct({
                        title: "Clear your recent places?",
                        body: ["Your bookmarks and your place in the book stay."],
                        action: "Clear",
                        cancelLabel: "Keep them",
                        destructive: true,
                        perform: () => {
                          onClearHistory();
                          setHistory([]);
                        },
                      })
                    }
                  />
                </View>
              </>
            )}
          </SectionBlock>
        </>
      )}
    </SheetScaffold>
  );
}
