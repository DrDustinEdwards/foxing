// A thread's posts and its reply box, on the thread's own page and under a chapter. Who may read and write was the gate's to say;
// this only shows the answer.
import { useCreatePost, useLikePost, usePinPost, useRemovePost } from "@foxing/client";
import "~/styles/club-talk.css";
import { useEditPost, useMorePosts, useSendPostPhoto } from "@foxing/client/post-edits";
import { personName, REACTION_WORDS } from "@foxing/client/read-words";
import { LEADER_REACTION, POST_REACTIONS } from "@foxing/types";
import type { PostReaction, ReadPostItem, ReadThreadPage } from "@foxing/types";
import { useHydrated } from "capsomer/react/hooks";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { SafetyActions } from "~/components/social/safety-actions";
import { FormError, Waiting } from "~/components/ui";

type At = { readId: string; threadId: string };

/** The longest side a posted picture keeps: enough for a page of a book to be read. */
const PHOTO_SIDE = 1600;

/** The picture redrawn no larger than a screen needs, as a JPEG: small to send, and without what the camera wrote into it. */
async function shrunk(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("no picture"))),
      "image/jpeg",
      0.85,
    ),
  );
}

/** The reactions anyone gives, then "Good point", which the people leading give and everyone sees once given. */
function Reactions({
  post,
  at,
  leads,
  own,
}: {
  post: ReadPostItem;
  at: At;
  leads: boolean;
  own: boolean;
}) {
  const react = useLikePost();
  const given = new Map(post.reactions.map((r) => [r.kind, r]));
  const kinds: PostReaction[] = [...POST_REACTIONS];
  if (leads || given.has(LEADER_REACTION)) kinds.push(LEADER_REACTION);
  return (
    <div className="cap-cluster" data-gap="3" role="group" aria-label="Reactions">
      {kinds.map((kind) => {
        const { mark, label } = REACTION_WORDS[kind];
        const mine = given.get(kind)?.mine ?? false;
        const count = given.get(kind)?.count ?? 0;
        return (
          <button
            key={kind}
            type="button"
            className="fx-post-reaction"
            aria-pressed={mine}
            aria-label={count > 0 ? `${label}, ${count}` : label}
            title={label}
            disabled={own || react.pending || (kind === LEADER_REACTION && !leads)}
            onClick={() => react.fire({ ...at, postId: post.id, kind, on: !mine })}
          >
            <span aria-hidden="true">{mark}</span>
            {kind === LEADER_REACTION ? ` ${label}` : ""}
            {count > 0 ? ` ${count}` : ""}
          </button>
        );
      })}
      <FormError error={react.error} />
    </div>
  );
}

function PostForm({
  at,
  post,
  parent,
  photos = false,
  onDone,
}: {
  at: At;
  /** A club or a read takes one picture with a new post. */
  photos?: boolean;
  /** Set to change a post that stands; left out to write a new one. */
  post?: ReadPostItem;
  /** The post being answered. */
  parent?: ReadPostItem;
  onDone?: () => void;
}) {
  const create = useCreatePost();
  const edit = useEditPost();
  const sendPhoto = useSendPostPhoto();
  const hydrated = useHydrated();
  const [photoError, setPhotoError] = useState<string | null>(null);
  const pending = create.pending || edit.pending || sendPhoto.pending;
  const error = (post ? edit : create).error ?? sendPhoto.error ?? photoError;
  const id = `post-${post?.id ?? parent?.id ?? at.threadId}`;
  const label = post
    ? "Change your post"
    : parent
      ? `Reply to ${personName(parent.author)}`
      : "Add a reply";

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const content = String(data.get("content") ?? "").trim();
    if (!content) return;
    const hasSpoiler = data.get("spoiler") === "on";
    const file = data.get("photo");
    let imageKey: string | undefined;
    setPhotoError(null);
    if (file instanceof File && file.size > 0) {
      const small = await shrunk(file).catch(() => null);
      if (!small) return setPhotoError("That file is not a picture Foxing can read.");
      imageKey = (await sendPhoto.run(small))?.imageKey;
      if (!imageKey) return;
    }
    const done = post
      ? await edit.run({ ...at, postId: post.id, content, hasSpoiler })
      : await create.run({ ...at, content, hasSpoiler, imageKey, parentPostId: parent?.id });
    if (!done) return;
    form.reset();
    onDone?.();
  }

  return (
    <form onSubmit={(e) => void send(e)} className="cap-stack" data-gap="3">
      <div className="cap-field">
        <label htmlFor={id} className="block fx-club-thread-field">
          {label}
        </label>
        <textarea
          id={id}
          name="content"
          rows={3}
          required
          defaultValue={post?.content}
          aria-describedby={`${id}-hint`}
          className="cap-input py-2 fx-club-thread-input"
        />
        <p id={`${id}-hint`} className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          @username tells that reader.
        </p>
      </div>
      {photos && !post ? (
        <div className="cap-field">
          <label htmlFor={`${id}-photo`} className="block fx-club-thread-field">
            Add a picture (optional)
          </label>
          <input id={`${id}-photo`} type="file" name="photo" accept="image/*" />
        </div>
      ) : null}
      <label className="cap-cluster" data-gap="3">
        <input type="checkbox" name="spoiler" defaultChecked={post?.hasSpoiler} />
        <span className="cap-text" data-size="small" data-face="ui">
          Gives something away: cover it until a reader asks
        </span>
      </label>
      <FormError error={error} />
      <div className="cap-cluster" data-gap="4">
        <button
          type="submit"
          disabled={pending || !hydrated}
          className="cap-btn"
          data-variant="primary"
          data-size={post || parent ? "sm" : undefined}
        >
          {pending ? "Posting..." : post ? "Save" : "Post reply"}
        </button>
        {onDone ? (
          <button type="button" className="fx-club-sections-btn" onClick={onDone}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}

function Post({
  post: p,
  replies,
  at,
  viewerId,
  leads,
  canWrite,
  photos,
  onBlocked,
}: {
  photos: boolean;
  post: ReadPostItem;
  /** The answers to it on this page, oldest first. */
  replies: ReadPostItem[];
  at: At;
  viewerId: string;
  leads: boolean;
  canWrite: boolean;
  onBlocked?: (authorId: string) => void;
}) {
  const remove = useRemovePost();
  const pin = usePinPost();
  const own = p.author?.id === viewerId;
  // A covered post stays covered until this reader asks; their own is theirs to see.
  const [shown, setShown] = useState(!p.hasSpoiler || own);
  const [form, setForm] = useState<"reply" | "edit" | null>(null);

  return (
    <li className="cap-stack" data-gap="3">
      <div className="cap-card cap-stack" data-gap="3">
        {shown ? (
          <>
            <p className="fx-club-thread-text">{p.content}</p>
            <Waiting held={p.held} />
            {p.hasPhoto ? (
              <img
                src={`/api/v1/posts/${p.id}/photo`}
                alt={`Posted by ${personName(p.author)}`}
                loading="lazy"
                className="fx-post-photo"
              />
            ) : null}
          </>
        ) : (
          <p className="cap-text" data-tone="dim" data-face="ui">
            This gives something away.{" "}
            <button type="button" className="fx-club-sections-btn" onClick={() => setShown(true)}>
              Show it
            </button>
          </p>
        )}
        <Waiting held={p.held} />
        <p className="fx-club-thread-caps">
          {p.isPinned ? "Pinned · " : ""}
          {own ? "You" : personName(p.author)} · <Time at={p.createdAt} format="exact" />
          {p.isEdited ? " · edited" : ""}
          {p.hasSpoiler && shown ? " · spoiler" : ""}
        </p>
        <Reactions post={p} at={at} leads={leads} own={own} />
        <div className="cap-cluster" data-gap="4">
          {canWrite ? (
            <button
              type="button"
              className="fx-club-sections-btn"
              onClick={() => setForm(form === "reply" ? null : "reply")}
            >
              Reply
            </button>
          ) : null}
          {own && canWrite ? (
            <button
              type="button"
              className="fx-club-sections-btn"
              onClick={() => setForm(form === "edit" ? null : "edit")}
            >
              Edit
            </button>
          ) : null}
          {leads ? (
            <button
              type="button"
              className="fx-club-sections-btn"
              disabled={pin.pending}
              onClick={() => pin.fire({ ...at, postId: p.id, on: !p.isPinned })}
            >
              {p.isPinned ? "Unpin" : "Pin"}
            </button>
          ) : null}
          {own || leads ? (
            <button
              type="button"
              className="fx-club-sections-btn"
              disabled={remove.pending}
              onClick={() => remove.fire({ ...at, postId: p.id })}
            >
              {own ? "Delete" : "Take down"}
            </button>
          ) : null}
          <SafetyActions
            person={p.author}
            targetType="club_post"
            targetId={p.id}
            onBlocked={p.author ? () => onBlocked?.(p.author?.id ?? "") : undefined}
          />
        </div>
        <FormError error={remove.error ?? pin.error} />
        {form ? (
          <PostForm
            at={at}
            post={form === "edit" ? p : undefined}
            parent={form === "reply" ? p : undefined}
            photos={photos}
            onDone={() => setForm(null)}
          />
        ) : null}
      </div>
      {replies.length > 0 ? (
        <ul
          className="cap-stack fx-post-replies"
          data-gap="3"
          aria-label={`Replies to ${personName(p.author)}`}
        >
          {replies.map((r) => (
            <Post
              key={r.id}
              post={r}
              replies={[]}
              at={at}
              viewerId={viewerId}
              leads={leads}
              canWrite={canWrite}
              photos={photos}
              onBlocked={onBlocked}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * Answers sit under the post they answer, one step in: an answer to an answer joins the same run. One whose post is on an earlier
 * page stands on its own.
 */
function threaded(posts: ReadPostItem[]) {
  const byId = new Map(posts.map((p) => [p.id, p]));
  const rootOf = (p: ReadPostItem): ReadPostItem => {
    const parent = p.parentPostId ? byId.get(p.parentPostId) : undefined;
    return parent ? rootOf(parent) : p;
  };
  const runs = new Map<string, ReadPostItem[]>();
  for (const p of posts) {
    const root = rootOf(p);
    if (root !== p) runs.set(root.id, [...(runs.get(root.id) ?? []), p]);
  }
  return posts
    .filter((p) => rootOf(p) === p)
    .map((post) => ({ post, replies: runs.get(post.id) ?? [] }));
}

export function Posts({
  page,
  viewerId,
  leads,
  onBlocked,
}: {
  page: ReadThreadPage;
  viewerId: string;
  /** The people leading pin a post, take one down and mark a good point. */
  leads: boolean;
  onBlocked?: (authorId: string) => void;
}) {
  const { read, thread } = page;
  const at = { readId: read.id, threadId: thread.id };
  // A book's forum takes words only.
  const photos = !read.bookSlug;
  const more = useMorePosts(thread.id, page.nextCursor);
  const posts = [...page.posts, ...(more.data?.pages.flatMap((p) => p.posts) ?? [])];

  return (
    <div className="cap-stack" data-gap="5">
      <ul className="cap-stack" data-gap="5" data-testid="post-list">
        {posts.length === 0 ? (
          <li className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            No posts yet.
          </li>
        ) : (
          threaded(posts).map(({ post, replies }) => (
            <Post
              key={post.id}
              post={post}
              replies={replies}
              at={at}
              viewerId={viewerId}
              leads={leads}
              canWrite={page.canWrite}
              photos={photos}
              onBlocked={onBlocked}
            />
          ))
        )}
      </ul>
      {more.hasNextPage ? (
        <button
          type="button"
          className="fx-club-sections-btn-2"
          disabled={more.isFetchingNextPage}
          onClick={() => void more.fetchNextPage()}
        >
          {more.isFetchingNextPage ? "Loading..." : "Show more posts"}
        </button>
      ) : null}
      {page.canWrite ? <PostForm at={at} photos={photos} /> : null}
    </div>
  );
}
