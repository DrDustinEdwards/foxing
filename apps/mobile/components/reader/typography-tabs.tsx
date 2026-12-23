import {
  type CanvasTheme,
  FONT_SIZE_PX,
  type FontSizeStep,
  MAX_THEMES,
  PRESET_THEMES,
  type ReaderPrefs,
  type SavedTheme,
} from "@/lib/reader-settings";
import { useColors } from "@/constants/colors";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { ToggleRow } from "@/components/settings/settings-rows";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { confirmAct, Line, TextField } from "@/components/ui/form-parts";
import { SectionBlock } from "@/components/ui/section-label";
import { CANVAS_PALETTE } from "./reader-screen-helpers";
import { Fonts } from "@/constants/fonts";
import { CheckCircle, Trash } from "phosphor-react-native";

const FONT_SIZES: Record<FontSizeStep, string> = {
  xs: "XS",
  s: "S",
  m: "M",
  l: "L",
  xl: "XL",
  "2xl": "2XL",
  "3xl": "3XL",
};

const CANVASES: Record<CanvasTheme, string> = {
  default: "Warm",
  sepia: "Sepia",
  dark: "Dark",
  oled: "OLED",
};

const steps = <K extends string>(labels: Record<K, string>) =>
  Object.entries(labels) as [K, string][];

interface TabProps {
  prefs: ReaderPrefs;
  onChange: (some: Partial<ReaderPrefs>) => void;
}

export function FontTab({ prefs, onChange }: TabProps) {
  const colors = useColors();
  const page = CANVAS_PALETTE[prefs.canvasTheme];
  const px = FONT_SIZE_PX[prefs.fontSize];
  return (
    <SectionBlock title="Font size" inset={0}>
      <View className="flex-row gap-1.5">
        {steps(FONT_SIZES).map(([size, label]) => {
          const active = size === prefs.fontSize;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              key={size}
              onPress={() => onChange({ fontSize: size })}
              className="flex-1 rounded-xl py-3 items-center border"
              style={{
                backgroundColor: active ? colors.brandUi : colors.bgSurface,
                borderColor: active ? colors.brandUi : colors.borderSubtle,
              }}
            >
              <Text
                style={{
                  fontFamily: Fonts.uiMedium,
                  fontSize: 12,
                  color: active ? colors.textOnBrand : colors.textPrimary,
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View
        className="mt-3 rounded-2xl p-4 border"
        style={{ backgroundColor: page.background, borderColor: colors.borderSubtle }}
      >
        <Text
          style={{ fontFamily: Fonts.body, fontSize: px, lineHeight: px * 1.7, color: page.text }}
        >
          The fox knew of foxing too: pages mottled with brown spots, the way time itself reads a
          beloved book.
        </Text>
      </View>
    </SectionBlock>
  );
}

export function CanvasTab({ prefs, onChange }: TabProps) {
  const colors = useColors();
  return (
    <>
      <SectionBlock title="Page color" inset={0}>
        <View className="flex-row gap-2">
          {steps(CANVASES).map(([canvas, label]) => {
            const { background, text } = CANVAS_PALETTE[canvas];
            const active = canvas === prefs.canvasTheme;
            return (
              <Pressable
                key={canvas}
                onPress={() => onChange({ canvasTheme: canvas })}
                className="flex-1 rounded-2xl py-5 items-center justify-center"
                style={{
                  backgroundColor: background,
                  borderWidth: 2,
                  borderColor: active ? colors.brandUi : colors.borderSubtle,
                }}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: active }}
              >
                <Text style={{ fontFamily: Fonts.body, fontSize: 16, color: text }}>Aa</Text>
                <View className="flex-row items-center mt-1 gap-1">
                  {active ? <CheckCircle color={text} size={12} /> : null}
                  <Text style={{ fontFamily: Fonts.ui, fontSize: 11, color: text }}>{label}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </SectionBlock>
      <SectionBlock title="Popular highlights" inset={0}>
        <ToggleRow
          label="Show popular highlights"
          value={prefs.popularHighlightsEnabled}
          onChange={(on) => onChange({ popularHighlightsEnabled: on })}
        />
      </SectionBlock>
    </>
  );
}

export function ThemesTab({
  themes,
  onKeep,
  prefs,
  onApply,
}: {
  themes: SavedTheme[];
  /** Saves the reader's themes as this list. */
  onKeep: (themes: SavedTheme[]) => void;
  prefs: ReaderPrefs;
  onApply: (theme: SavedTheme) => void;
}) {
  const colors = useColors();
  const [name, setName] = useState("");
  const save = () => {
    if (!name.trim()) return;
    onKeep([{ id: `custom-${Date.now()}`, name: name.trim(), prefs }, ...themes]);
    setName("");
  };
  const card = (theme: SavedTheme) => {
    const { fontSize, canvasTheme } = theme.prefs;
    return (
      <View key={theme.id} className={`${CARD} flex-row items-center`}>
        <Pressable
          accessibilityRole="button"
          onPress={() => onApply(theme)}
          className="px-4 py-3"
          style={{ flex: 1 }}
        >
          <Line tone="strong" size={14}>
            {theme.name}
          </Line>
          <Line tone="dim" size={12}>
            {`Text size ${FONT_SIZES[fontSize]}${theme.isPreset ? "" : `, ${CANVASES[canvasTheme]} page`}`}
          </Line>
        </Pressable>
        {theme.isPreset ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete ${theme.name}`}
            hitSlop={6}
            className="p-3"
            onPress={() =>
              confirmAct({
                title: `Delete ${theme.name}?`,
                body: ["The page keeps the look it has now."],
                action: "Delete",
                cancelLabel: "Keep it",
                destructive: true,
                perform: () => onKeep(themes.filter((t) => t.id !== theme.id)),
              })
            }
          >
            <Trash color={colors.textTertiary} size={16} />
          </Pressable>
        )}
      </View>
    );
  };
  return (
    <>
      <SectionBlock title="Your themes" inset={0}>
        <View className="gap-2">
          {themes.map(card)}
          {themes.length < MAX_THEMES ? (
            <>
              <TextField
                label="Save the look you have now as"
                value={name}
                onChangeText={setName}
                placeholder="Theme name"
                maxLength={40}
                returnKeyType="done"
                onSubmitEditing={save}
              />
              <Button quiet label="Save theme" disabled={!name.trim()} onPress={save} />
            </>
          ) : (
            <Line tone="dim">{`You have ${MAX_THEMES} themes, the most there can be. Delete one to save another.`}</Line>
          )}
        </View>
      </SectionBlock>
      <SectionBlock title="Presets" inset={0}>
        <View className="gap-2">{PRESET_THEMES.map(card)}</View>
      </SectionBlock>
    </>
  );
}
