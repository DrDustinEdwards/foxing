import type { BookRow } from "@/components/library/library-types";
import { useColors } from "@/constants/colors";
import { Pressable, Text, View } from "react-native";
import { Check, Pause } from "phosphor-react-native";
import { CoverBox } from "@/components/book/cover-box";
import { STATUS_SHELVES } from "@/components/library/library-types";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { Line } from "@/components/ui/form-parts";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Fonts } from "@/constants/fonts";

export function LibraryRow({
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
  const percent = Math.round(row.progressPct);
  const shelf = STATUS_SHELVES.find((s) => s.status === row.status)?.label;
  const again = {
    paused: { label: "Resume", onPress: onResume },
    finished: { label: "Read again", onPress: onReread },
  }[row.status as string];
  return (
    <View
      className={`${CARD} flex-row items-center mb-4 p-3`}
      style={
        editMode && selected
          ? { borderColor: colors.borderBrand, backgroundColor: colors.bgSelected }
          : undefined
      }
    >
      {/* The button sits beside the row, never in it: VoiceOver reads a Pressable as one element. */}
      <Pressable
        onPress={editMode ? onToggleSelect : onOpen}
        accessibilityRole={editMode ? "checkbox" : "button"}
        accessibilityState={editMode ? { checked: selected } : undefined}
        accessibilityLabel={[
          `${row.title} by ${row.author}`,
          shelf,
          row.status === "reading" && `${percent}% read`,
          downloaded && "Downloaded",
        ]
          .filter(Boolean)
          .join(", ")}
        className="flex-1 flex-row items-center"
        style={{ gap: 12 }}
      >
        {editMode ? (
          <View
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              borderWidth: 2,
              borderColor: selected ? colors.brandUi : colors.borderInteractive,
              backgroundColor: selected ? colors.brandUi : "transparent",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {selected ? <Check color={colors.textOnBrand} size={12} weight="bold" /> : null}
          </View>
        ) : null}
        <View>
          <CoverBox uri={row.coverUrl} width={60} height={90} />
          {row.status === "paused" ? (
            <View
              className="absolute inset-0 items-center justify-center"
              style={{ backgroundColor: colors.scrimLight, borderRadius: 6 }}
            >
              <Pause color={colors.textOnDark} size={20} weight="fill" />
            </View>
          ) : null}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}
            numberOfLines={2}
          >
            {row.title}
          </Text>
          <Line tone="dim" size={12} numberOfLines={1}>
            {row.author}
          </Line>
          {downloaded ? (
            <Line tone="dim" size={11}>
              Downloaded
            </Line>
          ) : null}
          {row.status === "reading" ? (
            <View style={{ marginTop: 6, gap: 2 }}>
              <ProgressBar ratio={row.progressPct / 100} />
              <Line tone="dim" size={11}>
                {percent}%
              </Line>
            </View>
          ) : null}
        </View>
      </Pressable>
      {again && !editMode ? (
        <View style={{ marginLeft: 12 }}>
          <Button
            quiet
            label={again.label}
            accessibilityLabel={`${again.label}: ${row.title}`}
            onPress={again.onPress}
          />
        </View>
      ) : null}
    </View>
  );
}
