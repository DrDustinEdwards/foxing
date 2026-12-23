import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { useCompanion, useCreatePost, useMeetingThread } from "@foxing/client";
import { useCallback, useEffect, useState } from "react";
import { View, Text, TextInput, Pressable, ActivityIndicator } from "react-native";
import { Sparkle, ArrowsClockwise } from "phosphor-react-native";
import { FieldLabel, SheetError } from "@/components/ui/form-field";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { CompanionStatus } from "@/components/reader/companion-status";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { inputStyle } from "@/components/ui/form-field";

interface DiscussionStarterSheetProps {
  visible: boolean;
  readId: string;
  bookId: string;
  chapterId: string;
  /** The chapter's own thread: the questions are posted there, behind the chapter's lock, and never in the read's open talk. */
  threadId?: string;
  /** For a meeting instead: `chapterId` is the last chapter it discusses, and the questions go in its own thread as a spoiler. */
  meeting?: { readId: string; meetingId: string; fromChapterId: string };
  onClose: () => void;
}

export function DiscussionStarterSheet({
  visible,
  readId,
  bookId,
  chapterId,
  threadId,
  meeting,
  onClose,
}: DiscussionStarterSheetProps) {
  const colors = useColors();
  const companion = useCompanion();
  const createPost = useCreatePost();
  const meetingThread = useMeetingThread();
  const resetCreatePost = createPost.reset;
  const generating = companion.pending;
  const posting = createPost.pending || meetingThread.pending;
  const [opening, setOpening] = useState("");
  const error = companion.planRequired
    ? "Drafted questions come with Plus. You can still write your own below."
    : companion.error
      ? `${companion.error} You can still write your own below.`
      : (meetingThread.error ?? createPost.error);

  const { run } = companion;
  const fromChapterId = meeting?.fromChapterId;
  const generate = useCallback(async () => {
    setOpening("");
    const answer = await run({
      action: "discussion_starter",
      bookId,
      readId,
      forChapterId: chapterId,
      fromChapterId,
    });
    if (answer) setOpening(answer.trim());
  }, [bookId, chapterId, fromChapterId, readId, run]);

  useEffect(() => {
    if (visible) {
      resetCreatePost();
      // oxlint-disable-next-line react/set-state-in-effect -- a fresh draft each time the sheet opens
      void generate();
    }
  }, [visible, generate, resetCreatePost]);

  async function post() {
    if (!opening.trim() || posting) return;
    const to = meeting ? (await meetingThread.run(meeting))?.threadId : threadId;
    if (!to) return;
    const sent = await createPost.run({
      readId: meeting?.readId ?? readId,
      threadId: to,
      content: opening.trim(),
      hasSpoiler: !!meeting,
    });
    if (sent) onClose();
  }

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
              Questions drafted by AI
            </Text>
          </View>
        </SheetCloseBar>
      }
      footer={
        <View className="flex-row items-center justify-end">
          <Pressable
            accessibilityRole="button"
            onPress={() => void post()}
            disabled={!opening.trim() || posting}
            className="px-5 py-2 rounded-full"
            style={{
              backgroundColor: opening.trim() ? colors.brandUi : colors.bgDisabled,
              opacity: posting ? 0.7 : 1,
            }}
          >
            {posting ? (
              <ActivityIndicator color={colors.textOnBrand} size="small" />
            ) : (
              <Text style={{ fontFamily: Fonts.uiMedium, color: colors.textOnBrand }}>
                {meeting ? "Post to the meeting's thread" : "Post to the chapter's talk"}
              </Text>
            )}
          </Pressable>
        </View>
      }
    >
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
            Drafting questions…
          </Text>
        </View>
      ) : (
        <>
          <FieldLabel>Questions</FieldLabel>
          <TextInput
            value={opening}
            onChangeText={setOpening}
            placeholder="What do you want to discuss?"
            placeholderTextColor={colors.textTertiary}
            multiline
            style={{ ...inputStyle(colors), height: 180, textAlignVertical: "top" }}
          />

          <Pressable
            accessibilityRole="button"
            onPress={() => void generate()}
            className="flex-row items-center justify-center gap-2 mt-4 py-2 rounded-full border"
            style={{ borderColor: colors.borderInteractive }}
          >
            <ArrowsClockwise color={colors.textPrimary} size={14} />
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}>
              Draft again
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
