// A thread's posts and its reply box, on the thread's own page and under a chapter. Who may read and write was the gate's to say;
// this only shows the answer.
import { useCreatePost, useLikePost, usePinPost, useRemovePost } from "@foxing/client";
import "~/styles/club-talk.css";
import { useEditPost, useMorePosts, useSendPostPhoto } from "@foxing/client/post-edits";
import { MUTED } from "@foxing/client/book-clubs";
import { personName, REACTION_WORDS } from "@foxing/client/read-words";
import { threaded } from "@foxing/client/talk-words";
import { LEADER_REACTION, POST_REACTIONS } from "@foxing/types";
import type { PostReaction, ReadPostItem, ReadThreadPage } from "@foxing/types";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { useHydrated } from "capsomer/react/hooks";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { Field, INPUT } from "~/components/form-fields";
import { SafetyActions } from "~/components/social/safety-actions";
import { Swap } from "~/components/swap";
import { FormError, ShowMore, Waiting } from "~/components/ui";
import { must } from "~/lib/read-form";
import "~/styles/clubs.css";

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
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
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
            className="cap-chip"
            data-size="sm"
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
  onSent,
}: {
  at: At;
  /** A club or a read takes one picture with a new post. */
  photos?: boolean;
  /** Set to change a post that stands; left out to write a new one. */
  post?: ReadPostItem;
  /** The post being answered. */
  parent?: ReadPostItem;
  onDone?: () => void;
  /** A new post is saved. */
  onSent: () => void;
}) {
  const create = useCreatePost();
  const edit = useEditPost();
  const sendPhoto = useSendPostPhoto();
  const hydrated = useHydrated();
  const [problem, setProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState(false);
  const pending = create.pending || edit.pending || sendPhoto.pending;
  const error = (post ? edit : create).error ?? sendPhoto.error ?? problem;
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
    setProblem(null);
    if (!content) return setProblem("Write something first.");
    const hasSpoiler = data.get("spoiler") === "on";
    const file = data.get("photo");
    let imageKey: string | undefined;
    if (file instanceof File && file.size > 0) {
      const small = await shrunk(file).catch(() => null);
      if (!small) return setProblem("That file is not a picture Foxing can read.");
      imageKey = (await sendPhoto.run(small))?.imageKey;
      if (!imageKey) return;
    }
    const done = post
      ? await edit.run({ ...at, postId: post.id, content, hasSpoiler })
      : await create.run({
          ...at,
          content,
          hasSpoiler,
          imageKey,
          imageAlt: String(data.get("photo-alt") ?? ""),
          parentPostId: parent?.id,
        });
    if (!done) return;
    form.reset();
    setPicked(false);
    if (!post) onSent();
    onDone?.();
  }

  return (
    <form onSubmit={(e) => void send(e)} className="cap-stack" data-gap="3">
      <div className="cap-field">
        <label htmlFor={id} className="block fx-field-label">
          {label}
        </label>
        <textarea
          id={id}
          name="content"
          rows={3}
          required
          defaultValue={post?.content}
          aria-describedby={`${id}-hint`}
          className="cap-input py-2 fx-full"
        />
        <p id={`${id}-hint`} className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          @username tells that reader.
        </p>
      </div>
      {photos && !post ? (
        <Field id={`${id}-photo`} label="Add a picture (optional)">
          <input
            id={`${id}-photo`}
            type="file"
            name="photo"
            accept="image/*"
            onChange={(e) => setPicked(!!e.target.files?.length)}
          />
        </Field>
      ) : null}
      {picked ? (
        <Field
          id={`${id}-photo-alt`}
          label="Describe the picture (optional)"
          help="For readers who cannot see it."
        >
          <input
            id={`${id}-photo-alt`}
            name="photo-alt"
            maxLength={500}
            aria-describedby={`${id}-photo-alt-help`}
            className={INPUT}
          />
        </Field>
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
          {post ? (pending ? "Saving..." : "Save") : pending ? "Posting..." : "Post reply"}
        </button>
        {onDone ? (
          <button type="button" className="fx-text-btn" onClick={onDone}>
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
  onSent,
}: {
  photos: boolean;
  onSent: () => void;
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
  const removing = useConfirmAction<true>();
  const own = p.author?.id === viewerId;
  // A covered post stays covered until this reader asks; their own is theirs to see.
  const [shown, setShown] = useState(!p.hasSpoiler || own);
  const [form, setForm] = useState<"reply" | "edit" | null>(null);

  return (
    <li className="cap-stack" data-gap="3">
      <div className="cap-card cap-stack" data-gap="3">
        {/* The words shown take the focus their button had. */}
        <Swap step={shown}>
          {shown ? (
            <>
              <p id={`post-text-${p.id}`} className="fx-club-thread-text" tabIndex={-1}>
                {p.content}
              </p>
              <Waiting held={p.held} />
              {p.hasPhoto ? (
                <img
                  src={`/api/v1/posts/${p.id}/photo`}
                  alt={p.imageAlt ?? `Posted by ${personName(p.author)}`}
                  aria-describedby={`post-text-${p.id}`}
                  loading="lazy"
                  className="fx-post-photo"
                />
              ) : null}
            </>
          ) : (
            <p className="cap-text" data-tone="dim" data-face="ui">
              This gives something away.{" "}
              <button type="button" className="fx-text-btn" onClick={() => setShown(true)}>
                Show it
              </button>
            </p>
          )}
        </Swap>
        <p className="fx-small-dim">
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
              className="fx-text-btn"
              onClick={() => setForm(form === "reply" ? null : "reply")}
            >
              Reply
            </button>
          ) : null}
          {own && canWrite ? (
            <button
              type="button"
              className="fx-text-btn"
              onClick={() => setForm(form === "edit" ? null : "edit")}
            >
              Edit
            </button>
          ) : null}
          {leads ? (
            <button
              type="button"
              className="fx-text-btn"
              disabled={pin.pending}
              onClick={() => pin.fire({ ...at, postId: p.id, on: !p.isPinned })}
            >
              {p.isPinned ? "Unpin" : "Pin"}
            </button>
          ) : null}
          {own || leads ? (
            <button
              type="button"
              className="fx-text-btn"
              disabled={remove.pending}
              onClick={(e) => removing.ask(true, e.currentTarget)}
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
        <ConfirmDialog
          open={removing.subject !== null}
          title={own ? "Delete this post?" : `Take down ${personName(p.author)}'s post?`}
          body={["Nobody here sees it any more. It cannot be put back."]}
          action={own ? "Delete" : "Take it down"}
          cancelLabel="Keep it"
          perform={async () => must(await remove.run({ ...at, postId: p.id }))}
          {...removing.props}
        />
        {form ? (
          <PostForm
            at={at}
            post={form === "edit" ? p : undefined}
            parent={form === "reply" ? p : undefined}
            photos={photos}
            onSent={onSent}
            onDone={() => setForm(null)}
          />
        ) : null}
      </div>
      {replies.length > 0 ? (
        <ul
          className="cap-stack fx-reply"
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
              onSent={onSent}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Said where a muted person would write. */
export function Muted({ until }: { until: number | null | undefined }) {
  // An API from before the notice sends none.
  if (until == null) return null;
  return (
    <p className="cap-text" data-size="small" data-face="ui" role="status">
      {MUTED} <Time at={until} format="exact" />.
    </p>
  );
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
  const [sent, setSent] = useState(false);
  const posts = [...page.posts, ...(more.data?.pages.flatMap((p) => p.posts) ?? [])];

  return (
    <div className="cap-stack" data-gap="5">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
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
              onSent={() => setSent(true)}
            />
          ))
        )}
      </ul>
      <ShowMore list={more} />
      {sent && more.hasNextPage ? (
        <p className="cap-text" data-size="small" data-face="ui" role="status">
          Posted. The newest posts are at the end: show more to reach yours.
        </p>
      ) : null}
      <Muted until={page.mutedUntil} />
      {page.canWrite ? <PostForm at={at} photos={photos} onSent={() => setSent(true)} /> : null}
    </div>
  );
}
