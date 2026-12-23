// Public profile at /u/:username. Core decides what each viewer may see; a private profile shows others a notice with its name,
// username, and avatar.
import { jsonLd, thing } from "@drdustinedwards/site-helpers/schema";
import { useProfilePage } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import { createDb, views } from "@foxing/core";
import type * as W from "@foxing/types";
import { ButtonLink, Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { CloseFriendToggle } from "~/components/social/close-friend-toggle";
import { FollowButton } from "~/components/social/follow-button";
import {
  ProfileActivity,
  ProfileCovers,
  ProfileDiary,
  ProfileHighlights,
  ProfileLists,
  ProfileSection,
  ProfileShelves,
} from "~/components/social/profile-parts";
import { SafetyActions } from "~/components/social/safety-actions";
import { Avatar, Container, EmptyState, TagPill } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { absoluteUrl, buildMeta, noindexPageMeta } from "~/lib/seo";
import { useNavigate } from "react-router";
import type { Route } from "./+types/u-profile";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const user = await sessionUserFromRequest(request, env);
  const viewerId = user?.id ?? null;
  const page = await views.profilePage(createDb(env.DB), params.username, viewerId);
  if (!page) throw new Response("Not found", { status: 404 });
  return { page, signedIn: !!viewerId };
}

export function meta({ loaderData, location }: Route.MetaArgs) {
  const data = loaderData?.page;
  if (!data) return noindexPageMeta("Reader | Foxing");
  const { username, avatarUrl } = data.profile;
  const name = personName(data.profile);
  const bio = data.isPrivate ? null : data.profile.bio;
  return [
    ...buildMeta({
      title: name,
      description: bio ?? `${name} (@${username}) on Foxing: reading diary, lists, and highlights.`,
      pathname: location.pathname,
      type: "profile",
      noindex: data.isPrivate,
      pageType: "ProfilePage",
    }),
    ...(data.isPrivate
      ? []
      : [
          jsonLd(
            thing("Person", {
              name,
              alternateName: `@${username}`,
              url: absoluteUrl(`/u/${username}`),
              image: avatarUrl,
              description: bio,
            }),
          ),
        ]),
  ];
}

export default function UProfile({ loaderData, params }: Route.ComponentProps) {
  const { signedIn } = loaderData;
  const navigate = useNavigate();
  const page = useProfilePage(params.username, loaderData.page).data;
  if (page.isPrivate) {
    return <PrivateProfile profile={page.profile} />;
  }
  const {
    profile,
    isOwner,
    isFollowing,
    viewerHasAsCloseFriend,
    followerCount,
    followingCount,
    booksRead,
    highlightCount,
    publicShelves,
    finishedBooks,
    publicHighlights,
    diary,
    lists,
    activity,
    currentlyReading,
  } = page;
  const name = personName(profile);

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <header className="items-start fx-u-profile-stack">
          <div className="items-start fx-u-profile-row">
            <Avatar src={profile.avatarUrl} name={name} size="lg" />
            <div className="cap-stack cap-shrink" data-gap="4">
              <div className="cap-stack fx-flip" data-gap="2">
                <h1 className="fx-u-profile-title">{name}</h1>
                <p className="fx-mono-body-dim">@{profile.username}</p>
              </div>
              {profile.bio ? <p className="fx-u-profile-text-2">{profile.bio}</p> : null}
              <dl className="fx-u-profile-stats">
                {booksRead === null ? null : <StatTile label="Books read" value={booksRead} />}
                <StatTile label="Highlights" value={highlightCount} />
                <StatTile label="Followers" value={followerCount} />
                <StatTile label="Following" value={followingCount} />
              </dl>
              {page.hasWriterPage ? (
                <Link to={`/writers/${profile.username}`} className="fx-u-profile-link">
                  Books by {name}
                </Link>
              ) : null}
              {profile.favoriteGenres.length > 0 ? (
                <div className="fx-u-profile-row-2">
                  {profile.favoriteGenres.slice(0, 6).map((g) => (
                    <TagPill key={g}>{g}</TagPill>
                  ))}
                </div>
              ) : null}
              <Link
                to={isOwner ? "/year" : `/u/${profile.username}/recap/${page.year}`}
                className="fx-u-profile-link"
              >
                {page.year} in reading
              </Link>
            </div>
          </div>
          {isOwner ? (
            <ButtonLink to="/settings">Edit profile</ButtonLink>
          ) : (
            <div className="items-end fx-u-profile-stack-2">
              <FollowButton userId={profile.id} following={isFollowing} signedIn={signedIn} />
              {signedIn ? (
                <CloseFriendToggle
                  userId={profile.id}
                  name={profile.displayName ?? profile.username}
                  isClose={viewerHasAsCloseFriend}
                />
              ) : null}
              <SafetyActions
                person={profile}
                targetType="profile"
                targetId={profile.id}
                onBlocked={() => void navigate("/people")}
              />
            </div>
          )}
        </header>

        {currentlyReading.length > 0 ? (
          <ProfileSection title="Currently reading">
            <ProfileCovers books={currentlyReading} />
          </ProfileSection>
        ) : null}

        {finishedBooks.length > 0 ? (
          <ProfileSection
            title="Recently finished"
            own={isOwner && { to: "/library", label: "Manage library" }}
          >
            <ProfileCovers books={finishedBooks} />
          </ProfileSection>
        ) : null}

        {publicHighlights.length > 0 ? (
          <ProfileSection
            title="Highlights"
            own={isOwner && { to: "/highlights", label: "All highlights" }}
          >
            <ProfileHighlights highlights={publicHighlights} />
          </ProfileSection>
        ) : null}

        {publicShelves.length > 0 ? (
          <ProfileSection title="Shelves">
            <ProfileShelves shelves={publicShelves} />
          </ProfileSection>
        ) : null}

        <div className="fx-u-profile-grid-2">
          <ProfileSection title="Diary" own={isOwner && { to: "/diary/new", label: "New entry" }}>
            <ProfileDiary entries={diary} person={profile} />
          </ProfileSection>

          <div className="cap-stack" data-gap="7">
            <ProfileSection title="Lists" own={isOwner && { to: "/lists/new", label: "New list" }}>
              <ProfileLists lists={lists} />
            </ProfileSection>
            <ProfileSection title="Activity">
              <ProfileActivity activity={activity} />
            </ProfileSection>
          </div>
        </div>
      </Container>
    </PageShell>
  );
}

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="cap-stack fx-flip" data-gap="2">
      <dt className="fx-caps fx-u-profile-caps-3">{label}</dt>
      <dd className="fx-u-profile-title-2">{value}</dd>
    </div>
  );
}

// Branded notice for a private profile: confirms the account exists without leaking any content.
function PrivateProfile({
  profile,
}: {
  profile: Extract<W.ProfilePage, { isPrivate: true }>["profile"];
}) {
  const navigate = useNavigate();
  const name = personName(profile);
  return (
    <PageShell>
      <Container className="cap-text fx-u-profile-wrap" data-align="center">
        <Avatar src={profile.avatarUrl} name={name} size="lg" />
        <div className="cap-stack fx-flip" data-gap="2">
          <h1 className="cap-title" data-size="2">
            {name}
          </h1>
          <p className="fx-mono-body-dim">@{profile.username}</p>
        </div>
        <EmptyState title="This profile is private" />
        <SafetyActions
          person={profile}
          targetType="profile"
          targetId={profile.id}
          onBlocked={() => void navigate("/people")}
        />
      </Container>
    </PageShell>
  );
}
