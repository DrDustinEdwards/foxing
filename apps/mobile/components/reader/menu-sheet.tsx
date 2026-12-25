import { SheetScaffold, useAfterClose } from "@/components/ui/sheet-scaffold";
import { View, Text, Pressable } from "react-native";
import {
  ClockCounterClockwise,
  Users,
  Books,
  Highlighter,
  ImageSquare,
  Share as ShareIcon,
  Moon,
  SpeakerHigh,
  ChatCircle,
  type Icon,
} from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Radius } from "@/constants/shape";
import { Fonts } from "@/constants/fonts";
import { shareText } from "@/lib/share-file";
import { LockBadge } from "./floating-pill-parts";

export type CompanionTool = "story_so_far" | "character_map";

export type MenuAction =
  | "ask-chat"
  | CompanionTool
  | "highlights"
  | "vocabulary"
  | "quote-card"
  | "my-read"
  | "listen"
  | "sleep-timer";

export const COMPANION_TOOL_TITLES: Record<CompanionTool, string> = {
  story_so_far: "The story so far",
  character_map: "Characters so far",
};

export type MenuView = "secondary" | "companion";

interface MenuItem {
  key: MenuAction | "share";
  Icon: Icon;
  label: string;
}

const SECONDARY: MenuItem[] = [
  { key: "listen", Icon: SpeakerHigh, label: "Listen" },
  { key: "sleep-timer", Icon: Moon, label: "Sleep timer" },
  { key: "highlights", Icon: Highlighter, label: "Highlights" },
  { key: "vocabulary", Icon: Books, label: "Vocabulary" },
  { key: "quote-card", Icon: ImageSquare, label: "Quote card" },
  { key: "share", Icon: ShareIcon, label: "Share" },
];

/** What the AI companion does: Foxing Plus, every one. */
const COMPANION: MenuItem[] = [
  { key: "ask-chat", Icon: ChatCircle, label: "Ask a question" },
  {
    key: "story_so_far",
    Icon: ClockCounterClockwise,
    label: COMPANION_TOOL_TITLES.story_so_far,
  },
  { key: "character_map", Icon: Users, label: COMPANION_TOOL_TITLES.character_map },
];

export function MenuSheet({
  visible,
  view,
  bookTitle,
  bookAuthor,
  chapterTitle,
  inRead,
  onAction,
  locked,
  onUpgrade,
  onClose,
}: {
  visible: boolean;
  view: MenuView;
  bookTitle: string;
  bookAuthor: string;
  chapterTitle: string;
  /** The reader holds a seat in a read of this book. */
  inRead: boolean;
  onAction: (action: MenuAction) => void;
  locked: boolean;
  onUpgrade: (feature: string) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const { choose, onDismiss } = useAfterClose(onClose);
  const companion = view === "companion";
  const items: MenuItem[] = companion
    ? COMPANION
    : [
        ...SECONDARY,
        ...(inRead ? [{ key: "my-read" as const, Icon: Users, label: "My read" }] : []),
      ];

  function select({ key, label }: MenuItem) {
    if (companion && locked) onUpgrade(label);
    else if (key !== "share") onAction(key);
    else
      shareText(
        `I'm reading ${bookTitle} by ${bookAuthor}${chapterTitle ? `, currently in "${chapterTitle}"` : ""}.`,
      );
  }

  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      variant="bottom"
      scroll={false}
      title={companion ? "Companion" : "This book"}
    >
      <View className="flex-row flex-wrap" style={{ paddingHorizontal: 12 }}>
        {items.map((item) => (
          <Pressable
            key={item.key}
            onPress={() => choose(() => select(item))}
            accessibilityRole="button"
            accessibilityLabel={companion && locked ? `${item.label}, Plus feature` : item.label}
            style={{ width: "33.3%", alignItems: "center", paddingVertical: 10 }}
          >
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: Radius,
                backgroundColor: colors.bgSunken,
                alignItems: "center",
                justifyContent: "center",
                marginBottom: 6,
              }}
            >
              <item.Icon color={colors.brandUi} size={20} />
              {companion && locked ? <LockBadge size={16} /> : null}
            </View>
            <Text
              numberOfLines={2}
              style={{
                fontFamily: Fonts.uiMedium,
                fontSize: 12,
                color: colors.textSecondary,
                textAlign: "center",
              }}
            >
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SheetScaffold>
  );
}
