import type { BookRow } from "@/components/library/library-types";
import { useColors } from "@/constants/colors";
import { CoverRadius } from "@/constants/shape";
import { Pressable, Text, View } from "react-native";
import { uploadWaiting, uploadWords } from "@foxing/client/uploads";
import { Check, Pause } from "phosphor-react-native";
import { RemoveUpload } from "@/components/library/remove-upload";
import { CoverBox } from "@/components/book/cover-box";
import { STATUS_SHELVES } from "@/components/library/library-types";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Fonts } from "@/constants/fonts";

/** One book of the shelf: its cover, how far the reader is, and what brings a set-down book back. */
export function LibraryTile({
  row,
  editMode,
  selected,
  downloaded,
  onToggleSelect,
  onOpen,
  onReread,
  onResume,
}: {
  row: BookRow;
  editMode: boolean;
  selected: boolean;
  downloaded: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
  onReread: () => void;
  onResume: () => void;
}) {
  const colors = useColors();
  const waiting = uploadWaiting(row);
  const reading = row.status === "reading" && !waiting;
  const percent = Math.round(row.progressPct);
  const shelf = STATUS_SHELVES.find((s) => s.status === row.status)?.label;
  const again = {
    paused: { label: "Resume", onPress: onResume },
    finished: { label: "Read again", onPress: onReread },
  }[row.status as string];
  return (
    // Half the row, so a last book alone keeps its size.
    <View style={{ width: "50%", paddingHorizontal: 6, marginBottom: 20, gap: 8 }}>
      {/* The button sits under the tile, never in it: VoiceOver reads a Pressable as one element. */}
      <Pressable
        onPress={editMode ? onToggleSelect : onOpen}
        disabled={waiting && !editMode}
        accessibilityRole={editMode ? "checkbox" : "button"}
        accessibilityState={editMode ? { checked: selected } : undefined}
        accessibilityLabel={[
          row.author ? `${row.title} by ${row.author}` : row.title,
          shelf,
          reading && `${percent}% read`,
          waiting && uploadWords(row),
          downloaded && "Downloaded",
        ]
          .filter(Boolean)
          .join(", ")}
        style={{ gap: 8 }}
      >
        <View>
          <CoverBox uri={row.coverUrl} width="100%" title={row.title} />
          {row.status === "paused" ? (
            <View
              className="absolute inset-0 items-center justify-center"
              style={{ backgroundColor: colors.scrimLight, borderRadius: CoverRadius }}
            >
              <Pause color={colors.textOnDark} size={28} weight="fill" />
            </View>
          ) : null}
          {editMode ? (
            <View
              className="absolute items-center justify-center rounded-lg"
              style={{
                top: 8,
                right: 8,
                width: 30,
                height: 30,
                backgroundColor: selected ? colors.textPrimary : colors.bgSurface,
              }}
            >
              {selected ? <Check color={colors.bgSurface} size={18} weight="bold" /> : null}
            </View>
          ) : null}
        </View>
        {reading ? <ProgressBar ratio={row.progressPct / 100} /> : null}
        <Text
          style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textSecondary }}
          numberOfLines={waiting ? undefined : 2}
        >
          {waiting ? uploadWords(row) : reading ? `${percent}% read` : row.title}
        </Text>
        {downloaded ? (
          <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary }}>
            Downloaded
          </Text>
        ) : null}
      </Pressable>
      {again && !editMode && !waiting ? (
        <Button
          quiet
          label={again.label}
          accessibilityLabel={`${again.label}: ${row.title}`}
          onPress={again.onPress}
        />
      ) : null}
      {row.fileStatus && !editMode ? <RemoveUpload bookId={row.bookId} title={row.title} /> : null}
    </View>
  );
}
