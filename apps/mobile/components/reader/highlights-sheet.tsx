import { useBookNotes } from "@foxing/client";
import { type HighlightColor, HIGHLIGHT_COLORS } from "@foxing/types";
import { useState } from "react";
import { Alert, View, Text, Pressable, ActivityIndicator } from "react-native";
import { Highlighter } from "phosphor-react-native";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Line } from "@/components/ui/form-parts";
import { Pill } from "@/components/ui/pill";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { highlightSwatch, useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { encodeLocator } from "@/components/reader/readium-helpers";
import { exportAsCsv, exportAsMarkdown, exportAsText } from "@/lib/export-annotations";
import { sharePrivateFile } from "@/lib/share-file";

const FORMATS = [
  { label: "Plain text", file: "txt", type: "text/plain", write: exportAsText },
  { label: "CSV", file: "csv", type: "text/csv", write: exportAsCsv },
  { label: "Markdown", file: "md", type: "text/markdown", write: exportAsMarkdown },
];

/** Mount it only while it is open. */
export function HighlightsSheet({
  bookTitle,
  bookAuthor,
  bookId,
  readId,
  onNavigate,
  onClose,
}: {
  bookTitle: string;
  bookAuthor: string;
  bookId: string;
  readId: string | null;
  onNavigate: (spot: string) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const layers = useBookNotes(bookId, readId);
  const [color, setColor] = useState<HighlightColor | null>(null);
  const [exporting, setExporting] = useState(false);
  const shown = (layers.data?.mine ?? [])
    .flatMap((m) =>
      (m.type === "highlight" || m.type === "note") && m.locator
        ? {
            id: m.id,
            spot: encodeLocator(m.locator),
            text: m.quote ?? "",
            // A note on a passage has no color of its own, and is marked in amber.
            color: m.color ?? "amber",
            note: m.body,
            // A note carries no chapter name; the position it was made at does.
            chapter: typeof m.locator.title === "string" ? m.locator.title : null,
          }
        : [],
    )
    .filter((h) => !color || h.color === color)
    .reverse();

  async function share({ file, type, write }: (typeof FORMATS)[number]) {
    try {
      await sharePrivateFile(`highlights.${file}`, type, "Your highlights", async () =>
        write(shown, bookTitle, bookAuthor),
      );
      setExporting(false);
    } catch {
      Alert.alert("Could not export your highlights", "Try again.");
    }
  }

  return (
    <SheetScaffold
      visible
      onClose={onClose}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
      header={
        <>
          <SheetCloseBar onClose={onClose}>My highlights</SheetCloseBar>
          <View className="flex-row flex-wrap px-4 pb-3" style={{ gap: 8 }}>
            <Pill compact label="All" active={!color} onPress={() => setColor(null)} />
            {HIGHLIGHT_COLORS.map((c) => (
              <Pressable
                key={c}
                accessibilityRole="button"
                accessibilityLabel={c}
                accessibilityState={{ selected: color === c }}
                onPress={() => setColor(color === c ? null : c)}
                hitSlop={{ top: 9, bottom: 9, left: 4, right: 4 }}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: highlightSwatch(colors, c),
                  borderWidth: color === c ? 3 : 1,
                  borderColor: color === c ? colors.textPrimary : colors.borderSubtle,
                }}
              />
            ))}
          </View>
          {shown.length > 0 ? (
            <View className="flex-row flex-wrap items-center px-4 pb-3" style={{ gap: 8 }}>
              {exporting ? (
                <>
                  <Line tone="dim">
                    Export {shown.length} highlight{shown.length === 1 ? "" : "s"} as
                  </Line>
                  {FORMATS.map((f) => (
                    <Pill compact key={f.file} label={f.label} onPress={() => void share(f)} />
                  ))}
                </>
              ) : (
                <Button quiet label="Export" onPress={() => setExporting(true)} />
              )}
            </View>
          ) : null}
        </>
      }
    >
      {layers.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 32 }} />
      ) : !layers.data ? (
        <ErrorState query={layers} />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<Highlighter color={colors.brandUi} size={28} />}
          title={color ? "No highlights in this color" : "No highlights yet"}
          body={color ? undefined : "Press and hold a word to start one."}
        />
      ) : (
        shown.map((h) => (
          <Pressable
            accessibilityRole="button"
            key={h.id}
            onPress={() => {
              onNavigate(h.spot);
              onClose();
            }}
            className={`${CARD} mb-3 flex-row overflow-hidden`}
          >
            <View style={{ width: 4, backgroundColor: highlightSwatch(colors, h.color) }} />
            <View style={{ flex: 1, padding: 12, gap: 6 }}>
              <Text
                style={{
                  fontFamily: Fonts.body,
                  fontSize: 14,
                  color: colors.textPrimary,
                  lineHeight: 21,
                }}
                numberOfLines={3}
              >
                {h.text}
              </Text>
              {h.chapter ? (
                <Line tone="dim" size={12} numberOfLines={1}>
                  {h.chapter}
                </Line>
              ) : null}
              {h.note ? (
                <Text
                  style={{
                    fontFamily: Fonts.bodyItalic,
                    fontSize: 13,
                    color: colors.textSecondary,
                  }}
                >
                  “{h.note}”
                </Text>
              ) : null}
            </View>
          </Pressable>
        ))
      )}
    </SheetScaffold>
  );
}
