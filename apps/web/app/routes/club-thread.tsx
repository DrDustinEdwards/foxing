import { useClubLive, useCreatePost, useThreadPage } from "@foxing/client";
import { Time } from "capsomer/react/time";
import { createDb, views } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { SafetyActions } from "~/components/social/safety-actions";
import { Container } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/club-thread";
import { useNavigate } from "react-router";
import { useHydrated } from "capsomer/react/hooks";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const page = await views.threadPage(createDb(env.DB), params.threadId, user.id, params.slug);
  if (!page) throw new Response("Not found", { status: 404 });
  return { page, viewerId: user.id };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${loaderData?.page.thread.title ?? "Thread"} | Foxing`);
}

export default function ClubThread({ loaderData, params }: Route.ComponentProps) {
  const { viewerId } = loaderData;
  const { club, thread, posts, isMember } = useThreadPage(params.threadId, loaderData.page).data;
  const { run, error, pending } = useCreatePost();
  const hydrated = useHydrated();
  const navigate = useNavigate();
  // A thread someone you blocked started is gone for you.
  const leave = () => void navigate(`/clubs/${club.slug}`);

  useClubLive(isMember ? club.id : null);

  async function post(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const content = String(new FormData(form).get("content") ?? "").trim();
    if (!content) return;
    if (await run({ threadId: thread.id, content })) form.reset();
  }

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="4">
          <p>
            <Link to={`/clubs/${club.slug}`} className="fx-club-thread-link">
              &larr; {club.name}
            </Link>
          </p>
          <h1 className="fx-club-thread-title">{thread.title}</h1>
          <SafetyActions
            person={thread.author}
            targetType="club_thread"
            targetId={thread.id}
            onBlocked={leave}
          />
        </div>

        <ul className="cap-stack" data-gap="5" data-testid="post-list">
          {posts.length === 0 ? (
            <li className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              No posts yet.
            </li>
          ) : (
            posts.map((p) => (
              <li key={p.id} className="cap-card">
                <p className="fx-club-thread-text">{p.content}</p>
                <p className="fx-club-thread-caps">
                  {p.author?.id === viewerId ? "You" : "Member"} ·{" "}
                  <Time at={p.createdAt} format="exact" />
                </p>
                <SafetyActions
                  person={p.author}
                  targetType="club_post"
                  targetId={p.id}
                  onBlocked={p.author?.id === thread.author?.id ? leave : undefined}
                />
              </li>
            ))
          )}
        </ul>

        {isMember ? (
          <form onSubmit={(e) => void post(e)} className="cap-stack" data-gap="3">
            <div className="cap-field">
              <label htmlFor="content" className="block fx-club-thread-field">
                Add a reply
              </label>
              <textarea
                id="content"
                name="content"
                rows={3}
                required
                className="cap-input py-2 fx-club-thread-input"
              />
            </div>
            {error ? (
              <p className="fx-club-thread-text-2" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={pending || !hydrated}
              className="cap-btn"
              data-variant="primary"
            >
              {pending ? "Posting..." : "Post reply"}
            </button>
          </form>
        ) : null}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
