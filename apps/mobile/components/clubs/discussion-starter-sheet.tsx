import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { useBookChapters, useCompanion, useCreateThread } from "@foxing/client";
import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
  ScrollView,
  Switch,
} from "react-native";
import { Sparkle, ArrowsClockwise } from "phosphor-react-native";
import { FieldLabel, SheetError } from "@/components/ui/form-field";
import { Pill } from "@/components/ui/pill";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { CompanionStatus } from "@/components/reader/companion-status";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { inputStyle } from "@/components/ui/form-field";

interface DiscussionStarterSheetProps {
  visible: boolean;
  clubId: string;
  bookTitle: string | null;
  bookId: string | null;
  onClose: () => void;
  onPosted?: (threadId: string) => void;
}

export function DiscussionStarterSheet({
  visible,
  clubId,
  bookTitle,
  bookId,
  onClose,
  onPosted,
}: DiscussionStarterSheetProps) {
  const colors = useColors();
  const companion = useCompanion();
  const createThread = useCreateThread();
  const resetCreateThread = createThread.reset;
  const generating = companion.pending;
  const posting = createThread.pending;
  const [title, setTitle] = useState("");
  const [opening, setOpening] = useState("");
  const [hasSpoilers, setHasSpoilers] = useState(false);
  const error = companion.planRequired
    ? "Discussion starters come with Plus. You can still write your own starter below."
    : companion.error
      ? `${companion.error} You can still write your own starter below.`
      : createThread.error
        ? "Couldn't post the thread. Check that you're a member."
        : null;

  // The questions are for one chapter, which the leader picks; the server refuses a request without it.
  const chapters = useBookChapters(bookId ?? "").data?.chapters.filter((c) => c.isBody) ?? [];
  const [forChapterId, setForChapterId] = useState<string | null>(null);

  const { run } = companion;
  const generate = useCallback(
    async (chapterId: string) => {
      if (!bookId) return;
      setForChapterId(chapterId);
      setOpening("");
      const answer = await run({
        action: "discussion_starter",
        bookId,
        readId: clubId,
        forChapterId: chapterId,
      });
      if (answer) setOpening(answer.trim());
    },
    [bookId, clubId, run],
  );

  useEffect(() => {
    if (visible) {
      // oxlint-disable-next-line react/set-state-in-effect -- resets the sheet each time it opens
      setTitle(bookTitle ? `Discussion: ${bookTitle}` : "");
      setOpening("");
      setHasSpoilers(false);
      setForChapterId(null);
      resetCreateThread();
    }
  }, [visible, bookTitle, resetCreateThread]);

  const post = useCallback(async () => {
    if (!title.trim() || !opening.trim() || posting) return;
    const res = await createThread.run({
      readId: clubId,
      title: title.trim(),
      body: opening.trim(),
      hasSpoilers,
    });
    if (res) {
      onPosted?.(res.thread.id);
      onClose();
    }
  }, [clubId, createThread, hasSpoilers, onClose, onPosted, opening, posting, title]);

  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      header={
        <SheetCloseBar onClose={onClose}>
          <View className="flex-row items-center gap-2">
            <Sparkle color={colors.brandUi} size={16} weight="regular" />
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textSecondary }}>
              AI Discussion Starter
            </Text>
          </View>
        </SheetCloseBar>
      }
      footer={
        <View className="flex-row items-center justify-end">
          <Pressable
            accessibilityRole="button"
            onPress={() => void post()}
            disabled={!title.trim() || !opening.trim() || posting}
            className="px-5 py-2 rounded-full"
            style={{
              backgroundColor: title.trim() && opening.trim() ? colors.brandUi : colors.bgDisabled,
              opacity: posting ? 0.7 : 1,
            }}
          >
            {posting ? (
              <ActivityIndicator color={colors.textOnBrand} size="small" />
            ) : (
              <Text style={{ fontFamily: Fonts.uiMedium, color: colors.textOnBrand }}>
                Post thread
              </Text>
            )}
          </Pressable>
        </View>
      }
    >
      {bookTitle ? null : (
        <Text
          style={{
            fontFamily: Fonts.body,
            fontSize: 13,
            color: colors.textTertiary,
            marginBottom: 16,
          }}
        >
          No current book set, generation will fail until the club picks one.
        </Text>
      )}

      {chapters.length > 0 ? (
        <>
          <FieldLabel>Draft questions for</FieldLabel>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
          >
            {chapters.map((c) => (
              <Pill
                key={c.id}
                label={c.title}
                active={forChapterId === c.id}
                onPress={() => void generate(c.id)}
              />
            ))}
          </ScrollView>
        </>
      ) : null}

      {generating ? (
        <View style={{ paddingVertical: 32, alignItems: "center" }}>
          <ActivityIndicator color={colors.brandUi} />
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 12,
              color: colors.textTertiary,
              marginTop: 8,
            }}
          >
            Drafting a starter…
          </Text>
        </View>
      ) : (
        <>
          <FieldLabel>Title</FieldLabel>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Thread title"
            placeholderTextColor={colors.textTertiary}
            style={inputStyle(colors)}
            maxLength={120}
          />

          <FieldLabel>Opening post</FieldLabel>
          <TextInput
            value={opening}
            onChangeText={setOpening}
            placeholder="What do you want to discuss?"
            placeholderTextColor={colors.textTertiary}
            multiline
            style={{ ...inputStyle(colors), height: 180, textAlignVertical: "top" }}
          />

          <View className="flex-row items-center justify-between mt-3 p-3 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark">
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}>
              Mark as containing spoilers
            </Text>
            <Switch
              value={hasSpoilers}
              onValueChange={setHasSpoilers}
              trackColor={{ false: colors.bgDisabled, true: colors.toggleOn }}
            />
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => forChapterId && void generate(forChapterId)}
            disabled={!forChapterId}
            className="flex-row items-center justify-center gap-2 mt-4 py-2 rounded-full border"
            style={{ borderColor: colors.borderInteractive }}
          >
            <ArrowsClockwise color={colors.textPrimary} size={14} />
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}>
              Re-generate
            </Text>
          </Pressable>
        </>
      )}

      {companion.consentRequired || companion.messageId ? (
        <CompanionStatus companion={companion} onAnswer={(a) => setOpening(a.trim())} />
      ) : error ? (
        <SheetError message={error} />
      ) : null}
    </SheetScaffold>
  );
}
