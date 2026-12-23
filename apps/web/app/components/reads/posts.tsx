// A thread's posts and its reply box, on the thread's own page and under a chapter. Who may read and write was the gate's to say;
// this only shows the answer.
import { useCreatePost, useLikePost, usePinPost, useRemovePost } from "@foxing/client";
import type { ReadThreadPage } from "@foxing/types";
import { useHydrated } from "capsomer/react/hooks";
import { Time } from "capsomer/react/time";
import { SafetyActions } from "~/components/social/safety-actions";
import { FormError, Waiting } from "~/components/ui";
import { personName } from "@foxing/client/read-words";

export function Posts({
  page,
  viewerId,
  leads,
  onBlocked,
}: {
  page: ReadThreadPage;
  viewerId: string;
  /** The people leading pin a post and take one down. */
  leads: boolean;
  onBlocked?: (authorId: string) => void;
}) {
  const { read, thread, posts } = page;
  const at = { readId: read.id, threadId: thread.id };
  const create = useCreatePost();
  const remove = useRemovePost();
  const pin = usePinPost();
  const like = useLikePost();
  const hydrated = useHydrated();

  async function post(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const content = String(new FormData(form).get("content") ?? "").trim();
    if (content && (await create.run({ ...at, content }))) form.reset();
  }

  return (
    <div className="cap-stack" data-gap="5">
      <ul className="cap-stack" data-gap="5" data-testid="post-list">
        {posts.length === 0 ? (
          <li className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            No posts yet.
          </li>
        ) : (
          posts.map((p) => {
            const own = p.author?.id === viewerId;
            return (
              <li key={p.id} className="cap-card">
                <p className="fx-club-thread-text">{p.content}</p>
                <Waiting held={p.held} />
                <p className="fx-club-thread-caps">
                  {p.isPinned ? "Pinned · " : ""}
                  {own ? "You" : personName(p.author)} · <Time at={p.createdAt} format="exact" />
                </p>
                <div className="cap-cluster" data-gap="4">
                  <button
                    type="button"
                    className="fx-club-sections-btn"
                    aria-pressed={p.likedByMe}
                    disabled={own || like.pending}
                    onClick={() => like.fire({ ...at, postId: p.id, on: !p.likedByMe })}
                  >
                    {p.likeCount > 0 ? `Like · ${p.likeCount}` : "Like"}
                  </button>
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
              </li>
            );
          })
        )}
      </ul>
      <FormError error={remove.error ?? pin.error ?? like.error} />

      {page.canWrite ? (
        <form onSubmit={(e) => void post(e)} className="cap-stack" data-gap="3">
          <div className="cap-field">
            <label htmlFor={`reply-${thread.id}`} className="block fx-club-thread-field">
              Add a reply
            </label>
            <textarea
              id={`reply-${thread.id}`}
              name="content"
              rows={3}
              required
              className="cap-input py-2 fx-club-thread-input"
            />
          </div>
          <FormError error={create.error} />
          <button
            type="submit"
            disabled={create.pending || !hydrated}
            className="cap-btn"
            data-variant="primary"
          >
            {create.pending ? "Posting..." : "Post reply"}
          </button>
        </form>
      ) : null}
    </div>
  );
}
