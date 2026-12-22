import { useCreatePost, useLikePost, usePinPost, useRemovePost } from "@foxing/client";
import type * as W from "@foxing/types";
import { useRouter } from "expo-router";
import { ChatCircleDots, PaperPlaneRight } from "phosphor-react-native";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Switch, Text, TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { PostCard } from "@/components/reads/post-card";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { authClient } from "@/lib/api";

/**
 * A thread's posts and the box that answers them, for the thread's own screen and a chapter's page: `list` goes in the screen's
 * scroll, `composer` under it. `onSent` runs once a post is in; `onBlocked` when the reader blocks the thread's own writer. The
 * people leading (`leads`) pin a post and take one down.
 */
export function usePosts(
  page: W.ReadThreadPage | null | undefined,
  {
    onSent,
    onBlocked,
    leads = false,
  }: { onSent?: () => void; onBlocked?: () => void; leads?: boolean } = {},
) {
  const colors = useColors();
  const router = useRouter();
  const viewerId = authClient.useSession().data?.user.id ?? null;
  const readId = page?.read.id ?? null;
  const threadId = page?.thread.id ?? null;
  const createPost = useCreatePost();
  const removePost = useRemovePost();
  const likePost = useLikePost();
  const pinPost = usePinPost();
  const posting = createPost.pending;
  const [body, setBody] = useState("");
  const [hasSpoilers, setHasSpoilers] = useState(false);
  const [replyTo, setReplyTo] = useState<W.ReadPostItem | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  const grouped = useMemo(() => {
    const posts = page?.posts ?? [];
    // A reply whose parent is not in the list (taken down, blocked, or on a later page) stands on its own.
    const ids = new Set(posts.map((p) => p.id));
    const topLevel = posts.filter((p) => !p.parentPostId || !ids.has(p.parentPostId));
    const childrenByParent = new Map<string, W.ReadPostItem[]>();
    for (const p of posts) {
      if (p.parentPostId) {
        const list = childrenByParent.get(p.parentPostId) ?? [];
        list.push(p);
        childrenByParent.set(p.parentPostId, list);
      }
    }
    return topLevel.map((p) => ({ post: p, replies: childrenByParent.get(p.id) ?? [] }));
  }, [page?.posts]);

  const send = useCallback(async () => {
    if (!threadId || !readId || !body.trim() || posting) return;
    const ok = await createPost.run({
      readId,
      threadId,
      parentPostId: replyTo?.id,
      content: body.trim(),
      hasSpoiler: hasSpoilers,
    });
    if (ok) {
      setBody("");
      setHasSpoilers(false);
      setReplyTo(null);
      onSent?.();
    }
  }, [body, createPost, hasSpoilers, onSent, posting, readId, replyTo, threadId]);

  const openPostActions = (post: W.ReadPostItem) => {
    const own = post.author?.id === viewerId;
    if (!threadId || !readId || !viewerId || (!own && !leads)) return;
    const at = { readId, threadId, postId: post.id };
    Alert.alert(leads ? "This post" : "Delete this post?", undefined, [
      ...(leads
        ? [
            {
              text: post.isPinned ? "Unpin" : "Pin",
              onPress: () => pinPost.fire({ ...at, on: !post.isPinned }),
            },
          ]
        : []),
      {
        text: own ? "Delete" : "Take down",
        style: "destructive" as const,
        onPress: () => removePost.fire(at),
      },
      { text: "Cancel", style: "cancel" as const },
    ]);
  };
  const actionsFor = (post: W.ReadPostItem) =>
    leads || (viewerId !== null && post.author?.id === viewerId)
      ? () => openPostActions(post)
      : undefined;

  const toggleReveal = useCallback((postId: string) => {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  }, []);

  if (!page) return { list: null, composer: null };
  const canPost = page.canWrite;
  const failed = createPost.error ?? likePost.error ?? removePost.error ?? pinPost.error;
  const like = (post: W.ReadPostItem) =>
    canPost && readId && threadId && post.author?.id !== viewerId
      ? () => likePost.fire({ readId, threadId, postId: post.id, on: !post.likedByMe })
      : undefined;
  const blocked = (post: W.ReadPostItem) =>
    post.author?.id === page.thread.author?.id ? onBlocked : undefined;

  const list = (
    <>
      {grouped.length === 0 ? (
        <View style={{ paddingVertical: 48, alignItems: "center" }}>
          <ChatCircleDots color={colors.textTertiary} size={32} weight="regular" />
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 13,
              color: colors.textTertiary,
              marginTop: 12,
            }}
          >
            Be the first to reply.
          </Text>
        </View>
      ) : (
        grouped.map(({ post, replies }) => (
          <View key={post.id}>
            <PostCard
              post={post}
              revealed={revealed.has(post.id)}
              canReply={canPost}
              onToggleReveal={() => toggleReveal(post.id)}
              onReply={() => setReplyTo(post)}
              onOpenAuthor={(username) => router.push(`/u/${username}` as never)}
              onLongPress={actionsFor(post)}
              onBlocked={blocked(post)}
              onLike={like(post)}
            />
            {replies.length > 0 ? (
              <View style={{ marginLeft: 24 }}>
                {replies.map((r) => (
                  <PostCard
                    key={r.id}
                    post={r}
                    nested
                    revealed={revealed.has(r.id)}
                    canReply={false}
                    onToggleReveal={() => toggleReveal(r.id)}
                    onOpenAuthor={(username) => router.push(`/u/${username}` as never)}
                    onLongPress={actionsFor(r)}
                    onBlocked={blocked(r)}
                    onLike={like(r)}
                  />
                ))}
              </View>
            ) : null}
          </View>
        ))
      )}
    </>
  );
  const composer = canPost ? (
    <KeyboardStickyView>
      <View
        className="border-t border-border-subtle-light dark:border-border-subtle-dark"
        style={{ backgroundColor: colors.bgSurface, padding: 10 }}
      >
        {replyTo ? (
          <View
            className="flex-row items-center justify-between px-2 py-1 mb-2 rounded-md"
            style={{ backgroundColor: colors.bgSelected }}
          >
            <Text
              style={{
                fontFamily: Fonts.ui,
                fontSize: 11,
                color: colors.textSecondary,
                flex: 1,
              }}
              numberOfLines={1}
            >
              Replying to {replyTo.author?.displayName ?? replyTo.author?.username ?? "reader"}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => setReplyTo(null)} hitSlop={8}>
              <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 11, color: colors.brandText }}>
                Cancel
              </Text>
            </Pressable>
          </View>
        ) : null}
        {failed ? (
          <Text
            style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.error, marginBottom: 6 }}
          >
            {failed}
          </Text>
        ) : null}
        <View className="flex-row items-end gap-2">
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder={replyTo ? "Write a reply…" : "Share your thoughts…"}
            placeholderTextColor={colors.textTertiary}
            multiline
            style={{
              flex: 1,
              maxHeight: 140,
              fontFamily: Fonts.body,
              fontSize: 15,
              color: colors.textPrimary,
              backgroundColor: colors.bgBase,
              borderColor: colors.borderSubtle,
              borderWidth: 1,
              borderRadius: 14,
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => void send()}
            disabled={!body.trim() || posting}
            accessibilityLabel="Send"
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: body.trim() ? colors.brandUi : colors.bgDisabled,
              opacity: posting ? 0.7 : 1,
            }}
          >
            {posting ? (
              <ActivityIndicator color={colors.textOnBrand} size="small" />
            ) : (
              <PaperPlaneRight color={colors.textOnBrand} size={16} weight="regular" />
            )}
          </Pressable>
        </View>
        <View className="flex-row items-center mt-2">
          <Switch
            value={hasSpoilers}
            onValueChange={setHasSpoilers}
            trackColor={{ false: colors.bgDisabled, true: colors.toggleOn }}
          />
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 12,
              color: colors.textSecondary,
              marginLeft: 8,
            }}
          >
            Contains spoilers
          </Text>
        </View>
      </View>
    </KeyboardStickyView>
  ) : null;
  return { list, composer };
}
