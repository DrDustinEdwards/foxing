import * as Sentry from "@sentry/react-native";
import { useCreatePost, usePinPost, useRemovePost } from "@foxing/client";
import { useEditPost, useMorePosts, useSendPostPhoto } from "@foxing/client/post-edits";
import { MUTED } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { threaded } from "@foxing/client/talk-words";
import type * as W from "@foxing/types";
import type { File } from "expo-file-system";
import { ImageSquare, PaperPlaneRight } from "phosphor-react-native";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  type AlertButton,
  Image,
  Platform,
  Pressable,
  TextInput,
  View,
} from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import {
  Check,
  inputStyle,
  Line,
  Problem,
  ShowMore,
  confirmRemove,
  whenText,
  WRITING_MAX,
  TextField,
} from "@/components/ui/form-parts";
import { PostCard } from "@/components/reads/post-card";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";
import { authClient } from "@/lib/api";
import { pickPostPhoto } from "@/lib/post-photo";
import { clientId } from "@/lib/sync-queue";
import { SPOILER_SWITCH } from "@/components/ui/spoiler-gate";

/** What the box is writing: a new post, an answer to one, or a change to the reader's own. */
type Writing = { kind: "reply" | "edit"; post: W.ReadPostItem } | null;

/**
 * A thread's posts and the box that answers them, for the thread's own screen and a chapter's page: `list` goes in the screen's
 * scroll, `composer` under it. `onSent` runs once a new post is in; `onBlocked` when the reader blocks the thread's own writer. The
 * people leading (`leads`) pin a post, take one down and mark a good point.
 */
export function usePosts(
  page: W.ReadThreadPage | null | undefined,
  {
    onSent,
    onBlocked,
    leads = false,
  }: { onSent?: () => void; onBlocked?: () => void; leads?: boolean } = {},
) {
  const viewerId = authClient.useSession().data?.user.id ?? null;
  const at = { readId: page?.read.id ?? "", threadId: page?.thread.id ?? "" };
  const more = useMorePosts(at.threadId, page?.nextCursor ?? null);
  const remove = useRemovePost();
  const pin = usePinPost();
  const [writing, setWriting] = useState<Writing>(null);
  if (!page) return { list: null, composer: null };

  const posts = [...page.posts, ...(more.data?.pages.flatMap((p) => p.posts) ?? [])];

  function openActions(post: W.ReadPostItem, own: boolean) {
    const to = { ...at, postId: post.id };
    const actions: AlertButton[] = [
      ...(own && page!.canWrite
        ? [{ text: "Edit", onPress: () => setWriting({ kind: "edit", post }) }]
        : []),
      ...(leads
        ? [
            {
              text: post.isPinned ? "Unpin" : "Pin",
              onPress: () => pin.fire({ ...to, on: !post.isPinned }),
            },
          ]
        : []),
      {
        text: own ? "Delete" : "Take down",
        style: "destructive",
        onPress: () => confirmRemove("post", own, () => remove.fire(to)),
      },
    ];
    // Android draws three buttons at most, and closes on a tap outside.
    if (Platform.OS === "ios" || actions.length < 3)
      actions.push({ text: "Cancel", style: "cancel" });
    Alert.alert(own ? "Your post" : "This post", undefined, actions, { cancelable: true });
  }

  const card = (post: W.ReadPostItem, nested: boolean) => {
    const own = viewerId !== null && post.author?.id === viewerId;
    return (
      <PostCard
        key={post.id}
        post={post}
        at={at}
        nested={nested}
        own={own}
        leads={leads}
        onReply={page.canWrite ? () => setWriting({ kind: "reply", post }) : undefined}
        onMore={own || leads ? () => openActions(post, own) : undefined}
        onBlocked={post.author?.id === page.thread.author?.id ? onBlocked : undefined}
      />
    );
  };

  const list = (
    <>
      {posts.length === 0 ? <Line tone="dim">No posts yet.</Line> : null}
      {threaded(posts).map(({ post, replies }) => (
        <View key={post.id}>
          {card(post, false)}
          {replies.length > 0 ? (
            <View style={{ marginLeft: 24 }}>{replies.map((r) => card(r, true))}</View>
          ) : null}
        </View>
      ))}
      <ShowMore list={more} />
      <Problem error={remove.error ?? pin.error} />
    </>
  );
  const box = {
    at,
    // A book's forum takes words only.
    photos: !page.read.bookSlug,
    onDone: (isNew: boolean) => {
      setWriting(null);
      if (isNew) onSent?.();
    },
    onCancel: () => setWriting(null),
  };
  const editing = writing?.kind === "edit";
  // The box for a new post stays, out of sight, while an old one is changed: what is half written in it is kept.
  const composer = page.canWrite ? (
    <>
      {editing ? <Composer key={writing.post.id} {...box} writing={writing} /> : null}
      <View style={{ display: editing ? "none" : "flex" }}>
        <Composer {...box} writing={editing ? null : writing} />
      </View>
    </>
  ) : (
    <Muted until={page.mutedUntil} />
  );
  return { list, composer };
}

/** Said where a muted person would write. */
export function Muted({ until }: { until: number | null | undefined }) {
  // An API from before the notice sends none.
  if (until == null) return null;
  return <Line>{`${MUTED} ${whenText(until)}.`}</Line>;
}

function Composer({
  at,
  writing,
  photos,
  onDone,
  onCancel,
}: {
  at: { readId: string; threadId: string };
  writing: Writing;
  photos: boolean;
  onDone: (isNew: boolean) => void;
  onCancel: () => void;
}) {
  const colors = useColors();
  const create = useCreatePost();
  const sent = useRef<{ key: string; id: string } | null>(null);
  const edit = useEditPost();
  const sendPhoto = useSendPostPhoto();
  const edited = writing?.kind === "edit" ? writing.post : null;
  const [body, setBody] = useState(edited?.content ?? "");
  const [hasSpoiler, setHasSpoiler] = useState(edited?.hasSpoiler ?? false);
  // Its key once it is sent: a post that then fails does not send the picture again.
  const [photo, setPhoto] = useState<{ file: File; imageKey?: string } | null>(null);
  const [photoAlt, setPhotoAlt] = useState("");
  const [photoError, setPhotoError] = useState<string | null>(null);
  const pending = create.pending || edit.pending || sendPhoto.pending;
  const content = body.trim();
  const label = edited
    ? "Change your post"
    : writing
      ? `Reply to ${personName(writing.post.author)}`
      : null;

  async function addPhoto() {
    setPhotoError(null);
    try {
      const picked = await pickPostPhoto();
      if (picked) setPhoto({ file: picked });
    } catch (err) {
      Sentry.captureException(err);
      setPhotoError("That file is not a picture Foxing can read.");
    }
  }

  async function send() {
    if (!content || pending) return;
    if (edited) {
      if (await edit.run({ ...at, postId: edited.id, content, hasSpoiler })) onDone(false);
      return;
    }
    const imageKey = photo && (photo.imageKey ?? (await sendPhoto.run(photo.file))?.imageKey);
    if (photo) {
      if (!imageKey) return;
      setPhoto({ ...photo, imageKey });
    }
    const parentPostId = writing?.post.id;
    // The same words sent again, after an answer that was lost, keep their id, so they are one post.
    const key = JSON.stringify([content, hasSpoiler, parentPostId, imageKey]);
    if (sent.current?.key !== key) sent.current = { key, id: clientId() };
    if (
      !(await create.run({
        ...at,
        id: sent.current.id,
        content,
        hasSpoiler,
        imageKey: imageKey ?? undefined,
        imageAlt: photoAlt,
        parentPostId,
      }))
    )
      return;
    sent.current = null;
    // What was typed while this one was on its way stays.
    setBody((now) => (now === body ? "" : now));
    setHasSpoiler(false);
    setPhoto(null);
    setPhotoAlt("");
    onDone(true);
  }

  return (
    <KeyboardStickyView>
      <View className="p-3 bg-bg-surface-light dark:bg-bg-surface-dark" style={{ gap: 8 }}>
        {label ? (
          <View className="flex-row items-center justify-between" style={{ gap: 8 }}>
            <Line style={{ flex: 1 }}>{label}</Line>
            <Button quiet label="Cancel" onPress={onCancel} />
          </View>
        ) : null}
        <Problem error={photoError ?? sendPhoto.error ?? create.error ?? edit.error} />
        {photo ? (
          <>
            <View className="flex-row items-center" style={{ gap: 10 }}>
              <Image
                source={{ uri: photo.file.uri }}
                alt="The picture you are adding"
                className="w-14 h-14 rounded-lg"
              />
              <Button
                quiet
                label="Remove the picture"
                onPress={() => {
                  setPhoto(null);
                  setPhotoAlt("");
                }}
              />
            </View>
            <TextField
              label="Describe the picture (optional)"
              help="For readers who cannot see it."
              value={photoAlt}
              onChangeText={setPhotoAlt}
              maxLength={500}
              autoCorrect
            />
          </>
        ) : null}
        <View className="flex-row items-end gap-2">
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder="Share your thoughts. @username tells that reader."
            placeholderTextColor={colors.textSecondary}
            accessibilityLabel={label ?? "Add a reply"}
            multiline
            maxLength={WRITING_MAX}
            autoFocus={edited !== null}
            style={[inputStyle(colors), { flex: 1, maxHeight: 140 }]}
          />
          {photos && !edited ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a picture"
              hitSlop={6}
              onPress={() => void addPhoto()}
              className="w-11 h-11 items-center justify-center"
            >
              <ImageSquare color={colors.textSecondary} size={22} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => void send()}
            disabled={!content || pending}
            accessibilityLabel={edited ? "Save" : "Send"}
            className="w-11 h-11 rounded-lg items-center justify-center"
            style={{ backgroundColor: content ? colors.brandUi : colors.bgDisabled }}
          >
            {pending ? (
              <ActivityIndicator color={colors.textOnBrand} size="small" />
            ) : (
              <PaperPlaneRight color={colors.textOnBrand} size={16} />
            )}
          </Pressable>
        </View>
        <Check label={SPOILER_SWITCH} on={hasSpoiler} onChange={setHasSpoiler} />
      </View>
    </KeyboardStickyView>
  );
}
