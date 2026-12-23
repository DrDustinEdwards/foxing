import { useBlock, useBlocks, usePeople } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import { views } from "@foxing/core";
import type { PeoplePage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { CloseFriendToggle } from "~/components/social/close-friend-toggle";
import { FollowButton } from "~/components/social/follow-button";
import { Avatar, Container, FormError, PageHeader, ShowMore } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/people";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, user } = await requireProfile(context, request);
  const [following, followers, close] = await Promise.all([
    views.people(db, user.id, "following"),
    views.people(db, user.id, "followers"),
    views.people(db, user.id, "close"),
  ]);
  return { following, followers, close };
}

export function meta() {
  return noindexPageMeta("People | Foxing");
}

function Row({
  p,
  children,
}: {
  p: { username: string; displayName: string | null; avatarUrl: string | null };
  children?: React.ReactNode;
}) {
  const name = personName(p);
  return (
    <li className="py-3 fx-between fx-people-card">
      <Link to={`/u/${p.username}`} className="fx-people-link">
        <Avatar src={p.avatarUrl} name={name} size="sm" />
        <span className="cap-shrink">
          <span className="cap-clamp block fx-field-label" data-lines="1">
            {name}
          </span>
          <span className="cap-clamp block fx-mono-dim" data-lines="1">
            @{p.username}
          </span>
        </span>
      </Link>
      {children}
    </li>
  );
}

function PeopleSection({
  title,
  empty,
  list,
  action,
}: {
  title: string;
  empty: string;
  list: ReturnType<typeof usePeople>;
  action: (p: PeoplePage["people"][number]) => React.ReactNode;
}) {
  const people = list.data?.pages.flatMap((page) => page.people) ?? [];
  return (
    <section className="cap-stack">
      <h2 className="cap-title" data-size="3">
        {title}
      </h2>
      {people.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {empty}
        </p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {people.map((p) => (
            <Row key={p.id} p={p}>
              {action(p)}
            </Row>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </section>
  );
}

export default function People({ loaderData }: Route.ComponentProps) {
  const following = usePeople("following", loaderData.following);
  const followers = usePeople("followers", loaderData.followers);
  const close = usePeople("close", loaderData.close);
  const blocked = useBlocks().data ?? [];
  const { fire, pending, error } = useBlock();
  const closeToggle = (p: PeoplePage["people"][number]) => (
    <CloseFriendToggle userId={p.id} name={personName(p)} isClose={p.isClose} />
  );

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <PageHeader title="People" />

        <PeopleSection
          title="Following"
          empty="Not following anyone yet."
          list={following}
          action={(p) => (
            <span className="cap-cluster" data-gap="3">
              {closeToggle(p)}
              <FollowButton userId={p.id} following signedIn />
            </span>
          )}
        />
        <PeopleSection
          title="Followers"
          empty="No followers yet."
          list={followers}
          action={(p) => <FollowButton userId={p.id} following={p.isFollowing} signedIn />}
        />
        <PeopleSection
          title="Close friends"
          empty="No close friends yet."
          list={close}
          action={closeToggle}
        />

        {blocked.length > 0 ? (
          <section className="cap-stack">
            <h2 className="cap-title" data-size="3">
              Blocked
            </h2>
            <ul className="cap-stack" data-gap="3">
              {blocked.map((p) => (
                <Row key={p.id} p={p}>
                  <button
                    type="button"
                    className="cap-btn"
                    disabled={pending}
                    onClick={() => fire({ userId: p.id, on: false })}
                  >
                    Unblock
                  </button>
                </Row>
              ))}
            </ul>
            <FormError error={error} />
          </section>
        ) : null}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
