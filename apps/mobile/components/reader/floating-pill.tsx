import { type ReactNode, useState } from "react";
import { View, Pressable } from "react-native";
import { useMe } from "@foxing/client";
import { type HighlightColor, HIGHLIGHT_COLORS } from "@foxing/types";
import {
  MagnifyingGlass,
  ClipboardText,
  DotsThree,
  Palette,
  ChatCircle,
  UsersThree,
  Translate,
  X as XIcon,
  type Icon,
} from "phosphor-react-native";
import { BottomSheetMenu } from "@/components/book/bottom-sheet-menu";
import { Button } from "@/components/ui/button";
import { Line } from "@/components/ui/form-parts";
import { Screen } from "@/components/ui/screen";
import { highlightSwatch, useColors } from "@/constants/colors";
import { Radius } from "@/constants/shape";
import {
  PrivacySelector,
  visibilityToPrivacy,
  type PrivacyTier,
} from "@/components/privacy-selector";
import { PillAction } from "./floating-pill-parts";

interface PillActionDef {
  id: string;
  label: string;
  Icon: Icon;
  onPress: () => void;
  gated?: boolean;
}

/** What can be done with the words selected. Key it by the selection, so each one starts at its first step. */
export function FloatingPill({
  word,
  onDismiss,
  onLookup,
  onAnalyze,
  onAsk,
  onTranslate,
  readId,
  readName,
  onComment,
  onHighlight,
  locked,
  onUpgrade,
}: {
  /** One word is selected, not a passage. */
  word: boolean;
  onDismiss: () => void;
  onLookup: () => void;
  onAnalyze: () => void;
  onAsk: () => void;
  onTranslate: () => void;
  /** The read the reader holds a seat in for this book, to comment in and share a highlight with. */
  readId: string | null;
  readName?: string;
  onComment: () => void;
  onHighlight: (color: HighlightColor, privacy: PrivacyTier) => void;
  locked: boolean;
  onUpgrade: (feature: string) => void;
}) {
  const colors = useColors();
  const [highlighting, setHighlighting] = useState(false);
  const [color, setColor] = useState<HighlightColor | null>(null);
  // New highlights start at the reader's own default audience (private unless they chose otherwise), never public.
  const usual = visibilityToPrivacy(useMe().data?.profile?.visibility.defaultAnnotation);
  const [chosen, setChosen] = useState<PrivacyTier | null>(null);
  const [allOptionsOpen, setAllOptionsOpen] = useState(false);
  const privacy = chosen ?? usual;

  if (color)
    return (
      <Card label="Choose who can see the highlight" wide>
        <View className="flex-row items-center" style={{ marginBottom: 8, gap: 8 }}>
          <Swatch color={color} size={18} />
          <Line>Who can see this?</Line>
        </View>
        <PrivacySelector
          value={privacy}
          onChange={setChosen}
          readId={readId}
          readName={readName}
          dense
        />
        <View className="flex-row items-center justify-end" style={{ marginTop: 10, gap: 10 }}>
          <Button quiet label="Back" onPress={() => setColor(null)} />
          <Button label="Save" onPress={() => onHighlight(color, privacy)} />
        </View>
      </Card>
    );
  if (highlighting)
    return (
      <Card label="Choose a highlight color">
        {HIGHLIGHT_COLORS.map((c) => (
          <Pressable
            key={c}
            accessibilityRole="button"
            accessibilityLabel={`Highlight in ${c}`}
            onPress={() => setColor(c)}
            hitSlop={{ top: 8, bottom: 8 }}
            style={{ paddingHorizontal: 5 }}
          >
            <Swatch color={c} size={30} />
          </Pressable>
        ))}
        <PillAction Icon={XIcon} label="Cancel" onPress={() => setHighlighting(false)} />
      </Card>
    );

  const highlight = {
    id: "highlight",
    label: "Highlight",
    Icon: Palette,
    onPress: () => setHighlighting(true),
  };
  const ask = { id: "ask", label: "Ask", Icon: ChatCircle, onPress: onAsk, gated: true };
  const translate = {
    id: "translate",
    label: "Translate",
    Icon: Translate,
    onPress: onTranslate,
    gated: true,
  };
  const all: PillActionDef[] = word
    ? [
        { id: "lookup", label: "Look up", Icon: MagnifyingGlass, onPress: onLookup },
        highlight,
        translate,
        ask,
      ]
    : [
        { id: "analyze", label: "Analyze", Icon: ClipboardText, onPress: onAnalyze, gated: true },
        ask,
        highlight,
        ...(readId
          ? [{ id: "comment", label: "Comment", Icon: UsersThree, onPress: onComment }]
          : []),
        translate,
      ];
  const actions = all.map((a) =>
    locked && a.gated
      ? { ...a, locked, onPress: () => onUpgrade(a.label) }
      : { ...a, locked: false },
  );

  return (
    <>
      <Card label={word ? "Word actions" : "Passage actions"}>
        {actions.map(({ id, ...action }, i) => (
          <PillAction key={id} {...action} primary={i === 0} />
        ))}
        <View
          style={{
            width: 1,
            height: 22,
            backgroundColor: colors.bgSunken,
            marginHorizontal: 2,
          }}
        />
        <PillAction Icon={DotsThree} label="All options" onPress={() => setAllOptionsOpen(true)} />
        <PillAction Icon={XIcon} label="Dismiss" onPress={onDismiss} />
      </Card>
      <BottomSheetMenu
        visible={allOptionsOpen}
        title={word ? "This word" : "This passage"}
        items={actions.map((a) => (a.locked ? { ...a, label: `${a.label} (Plus)` } : a))}
        onClose={() => setAllOptionsOpen(false)}
      />
    </>
  );
}

function Swatch({ color, size }: { color: HighlightColor; size: number }) {
  const colors = useColors();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: highlightSwatch(colors, color),
        // Yellow and amber are too light to be told from the card without one.
        borderWidth: 1,
        borderColor: colors.textSecondary,
      }}
    />
  );
}

/** Along the bottom, so it never covers Android's own selection bar or the words selected at the top of the page. */
function Card({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  const colors = useColors();
  return (
    <Screen
      bare
      edges={["bottom"]}
      pointerEvents="box-none"
      className="absolute bottom-0 left-0 right-0 items-center px-2"
    >
      {/* Not `accessible`: that would make one element of it and hide its buttons from VoiceOver. */}
      <View
        accessibilityViewIsModal
        accessibilityLabel={label}
        className={wide ? undefined : "flex-row items-center"}
        style={{
          marginBottom: 56,
          maxWidth: "100%",
          width: wide ? 340 : undefined,
          backgroundColor: colors.bgSurface,
          borderRadius: Radius,
          padding: wide ? 14 : 4,
          shadowColor: colors.shadowMd,
          shadowOpacity: 1,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 6,
        }}
      >
        {children}
      </View>
    </Screen>
  );
}
