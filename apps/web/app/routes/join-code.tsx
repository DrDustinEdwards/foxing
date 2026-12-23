import { useJoinByCode } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { useNavigate } from "react-router";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { bookClubsDomain, clubsRepo } from "@foxing/core";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/join-code";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, user } = await requireProfile(context, request);
  const club = await clubsRepo.getClubByJoinCode(db, params.code);
  if (!club) throw new Response("Invite not found", { status: 404 });
  const [memberCount, membership] = await Promise.all([
    clubsRepo.countActiveMembers(db, club.id),
    clubsRepo.getMembership(db, club.id, user.id),
  ]);

  return {
    code: params.code,
    club: {
      slug: club.slug ?? club.id,
      name: club.name,
      description: club.description,
      // Joined on its own page, where the reader says they are 18 or over, agrees to its rules and answers its questions.
      joinThere: club.adultsOnly || !!club.rules || (club.joinQuestions ?? []).length > 0,
    },
    // A book club's link lands on the club's page, a read's on the read's.
    isClub: bookClubsDomain.isBookClub(club),
    memberCount,
    alreadyMember: membership?.status === "active",
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`Join ${loaderData?.club?.name ?? "a read"} | Foxing`);
}

export default function JoinCode({ loaderData }: Route.ComponentProps) {
  const { code, club, memberCount, alreadyMember, isClub } = loaderData;
  const home = `/${isClub ? "clubs" : "reads"}/${club.slug}`;
  const what = isClub ? "club" : "read";
  const navigate = useNavigate();
  const { run, error, pending } = useJoinByCode();

  async function join() {
    // A seat that waits on the leader or on payment says so on the page the code opens.
    if (club.joinThere || (await run({ code }))) void navigate(`${home}?code=${code}`);
  }

  return (
    <PageShell>
      <Container className="cap-text cap-stack" data-align="center" data-gap="7">
        <div className="cap-stack" data-gap="4" data-align="center">
          <div className="cap-stack" data-gap="3" data-align="center">
            <p className="fx-join-code-caps">You have been invited to</p>
            <h1 className="fx-join-code-title">{club.name}</h1>
          </div>
          {club.description ? <p className="fx-join-code-text">{club.description}</p> : null}
          <p className="fx-join-code-text-2">{count(memberCount, isClub ? "member" : "reader")}</p>
        </div>
        <div className="cap-stack" data-gap="4" data-align="center">
          {alreadyMember ? (
            <button
              type="button"
              onClick={() => void navigate(home)}
              className="cap-btn"
              data-variant="primary"
            >
              Open the {what}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void join()}
              disabled={pending}
              className="cap-btn"
              data-variant="primary"
            >
              {pending ? "Joining..." : `Join this ${what}`}
            </button>
          )}
          {error ? (
            <p className="fx-join-code-text-3" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
