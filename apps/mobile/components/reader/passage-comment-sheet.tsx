import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { useBookNotes, useMe, useSaveNote } from "@foxing/client";
import type * as W from "@foxing/types";
import { passageNotes } from "@/lib/passage-notes";
import { clientId } from "@/lib/sync-queue";
import { useCallback, useEffect, useState } from "react";
import { View, Text } from "react-native";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { decodeLocator, locatorKey } from "./readium-helpers";
import { PassageCommentComposer } from "./passage-comment-composer";
import { PassageCommentList } from "./passage-comment-list";

interface PassageCommentSheetProps {
  visible: boolean;
  bookId: string;
  cfi: string | null;
  passageText: string;
  /** The read whose seat the reader holds for this book; null when there is none, and then nothing can be posted. */
  readId: string | null;
  onClose: () => void;
}

export function PassageCommentSheet({
  visible,
  bookId,
  cfi,
  passageText,
  readId,
  onClose,
}: PassageCommentSheetProps) {
  const colors = useColors();
  const layers = useBookNotes(bookId, readId);
  const me = useMe();
  const post = useSaveNote();
  const [body, setBody] = useState("");
  const [hasSpoilers, setHasSpoilers] = useState(false);
  const [replyTo, setReplyTo] = useState<W.ReadNote | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (visible) {
      // oxlint-disable-next-line react/set-state-in-effect -- resets the sheet each time it opens
      setBody("");
      setHasSpoilers(false);
      setReplyTo(null);
      setRevealed(new Set());
    }
  }, [visible]);

  const passage = decodeLocator(cfi ?? undefined);
  const comments = passageNotes(layers.data, readId).filter(
    (c) =>
      passage &&
      locatorKey(c.locator as unknown as Parameters<typeof locatorKey>[0]) === locatorKey(passage),
  );
  const { leader = [], group = [], mine = [] } = layers.data ?? {};
  // The reader's own reply can come in both the group's list and their own: shown once.
  const replies = [
    ...new Map(
      [...leader, ...group, ...mine]
        .filter((c) => c.parentId && comments.some((p) => p.id === c.parentId))
        .map((c) => [c.id, c]),
    ).values(),
  ];

  const toggleReveal = useCallback((key: string) => {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const profile = me.data?.profile;
  const send = useCallback(() => {
    const text = body.trim();
    if (!text || !readId || !cfi || !profile) return;
    post.fire({
      id: clientId(),
      bookId,
      visibility: "read",
      readId,
      body: text,
      ...(replyTo
        ? { type: "comment", parentId: replyTo.id }
        : {
            type: "note",
            locator: (decodeLocator(cfi) as unknown as W.Locator | undefined) ?? null,
            quote: passageText,
          }),
      containsSpoilers: hasSpoilers,
      you: {
        id: profile.id,
        username: profile.username,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
      },
    });
    setBody("");
    setReplyTo(null);
    setHasSpoilers(false);
  }, [body, bookId, cfi, hasSpoilers, passageText, post, profile, readId, replyTo]);

  const canPost = !!readId && !!cfi;

  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 16 }}
      stickyFooter
      footer={
        <PassageCommentComposer
          body={body}
          onChangeBody={setBody}
          hasSpoilers={hasSpoilers}
          onChangeHasSpoilers={setHasSpoilers}
          posting={post.pending}
          canPost={canPost}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSend={send}
        />
      }
      header={
        <>
          <SheetCloseBar onClose={onClose}>Passage discussion</SheetCloseBar>

          {/* Passage quote */}
          <View
            className="mx-4 mb-2 p-3 rounded-xl"
            style={{
              backgroundColor: colors.bgSunken,
              borderLeftWidth: 3,
              borderLeftColor: colors.brandUi,
            }}
          >
            <Text
              style={{
                fontFamily: Fonts.body,
                fontSize: 13,
                color: colors.textPrimary,
                lineHeight: 19,
                fontStyle: "italic",
              }}
              numberOfLines={4}
            >
              “{passageText || "Selected passage"}”
            </Text>
          </View>
        </>
      }
    >
      {post.error ? (
        <Text
          accessibilityRole="alert"
          style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.error, marginBottom: 8 }}
        >
          {post.error}
        </Text>
      ) : null}
      <PassageCommentList
        loading={layers.isPending}
        comments={comments}
        replies={replies}
        talk={layers.data?.talk}
        revealed={revealed}
        onToggleReveal={toggleReveal}
        onReply={setReplyTo}
      />
    </SheetScaffold>
  );
}
