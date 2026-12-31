import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { useBookNotes, useMe, useSaveNote } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import { ChatCircleDots } from "phosphor-react-native";
import { ActivityIndicator, View, Text } from "react-native";
import { useState } from "react";
import { passageNotes } from "@/lib/passage-notes";
import { clientId } from "@/lib/sync-queue";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { decodeLocator, encodeLocator, samePassage } from "./readium-helpers";
import type { PassagePillState } from "./reader-types";
import { CommentCard } from "./passage-comment-card";
import { PassageCommentComposer } from "./passage-comment-composer";

/** Key it by the passage: each one's discussion starts with an empty box. */
export function PassageCommentSheet({
  bookId,
  passage,
  readId,
  readName,
  onClose,
}: {
  bookId: string;
  passage: PassagePillState;
  /** The read whose seat the reader holds for this book; null when there is none, and then nothing can be posted. */
  readId: string | null;
  readName?: string;
  onClose: () => void;
}) {
  const colors = useColors();
  const layers = useBookNotes(bookId, readId);
  const profile = useMe().data?.profile;
  const post = useSaveNote();
  const [body, setBody] = useState("");
  const [hasSpoilers, setHasSpoilers] = useState(false);
  const [replyTo, setReplyTo] = useState<W.ReadNote | null>(null);

  const comments = passageNotes(layers.data, readId).filter((c) =>
    samePassage(encodeLocator(c.locator!), passage.spot),
  );
  const { leader = [], group = [], mine = [], talk } = layers.data ?? {};
  // The reader's own reply can come in both the group's list and their own: shown once.
  const replies = [...new Map([...leader, ...group, ...mine].map((c) => [c.id, c])).values()];

  async function send() {
    const text = body.trim();
    if (!text || !readId || !profile) return;
    const sent = await post.run({
      id: clientId(),
      bookId,
      visibility: "read",
      readId,
      body: text,
      ...(replyTo
        ? { type: "comment", parentId: replyTo.id }
        : { type: "note", locator: decodeLocator(passage.spot) ?? null, quote: passage.text }),
      containsSpoilers: hasSpoilers,
      you: {
        id: profile.id,
        username: profile.username,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
      },
    });
    // Refused, the words stay in the box with the reason beside them.
    if (!sent) return;
    // What was typed while this one was on its way stays.
    setBody((now) => (now === body ? "" : now));
    setReplyTo(null);
    setHasSpoilers(false);
  }

  return (
    <SheetScaffold
      visible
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
          error={post.error}
          canPost={!!readId && !!profile}
          inRead={!!readId}
          replyTo={replyTo && personName(replyTo.author)}
          onCancelReply={() => setReplyTo(null)}
          onSend={() => void send()}
        />
      }
      header={
        <>
          <SheetCloseBar onClose={onClose}>
            {readName ? `Discussion in ${readName}` : "Passage discussion"}
          </SheetCloseBar>
          <View className="mx-4 mb-2 p-3 rounded-lg" style={{ backgroundColor: colors.fill }}>
            <Text
              style={{
                fontFamily: Fonts.bookItalic,
                fontSize: 13,
                color: colors.textPrimary,
                lineHeight: 19,
              }}
              numberOfLines={4}
            >
              “{passage.text || "Selected passage"}”
            </Text>
          </View>
        </>
      }
    >
      {layers.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 32 }} />
      ) : !layers.data ? (
        <ErrorState query={layers} />
      ) : comments.length === 0 ? (
        <EmptyState
          icon={<ChatCircleDots color={colors.brandUi} size={28} />}
          title="No comments yet"
        />
      ) : (
        comments.map((c) => (
          <CommentCard
            key={c.id}
            comment={c}
            replies={replies.filter((r) => r.parentId === c.id)}
            // An answer is to a read's group; a close friend's note has none.
            onReply={
              c.readId && c.chapterId && talk?.includes(c.chapterId)
                ? () => setReplyTo(c)
                : undefined
            }
          />
        ))
      )}
    </SheetScaffold>
  );
}
