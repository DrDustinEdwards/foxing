import { useJoinByCode } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { useNavigate } from "react-router";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { bookClubsDomain, clubsRepo, views } from "@foxing/core";
import { personName } from "@foxing/client/read-words";
import { CoverImage } from "~/components/cover-image";
import { ButtonLink, Link } from "capsomer/react/link";
import { openPage } from "~/lib/profile.server";
import type { Route } from "./+types/join-code";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/clubs.css";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  // Anyone with the link sees what they are invited to; joining takes an account.
  const { db, userId } = await openPage(context, request);
  const club = await clubsRepo.getClubByJoinCode(db, params.code);
  if (!club) throw new Response("Invite not found", { status: 404 });
  const [memberCount, membership, preview] = await Promise.all([
    clubsRepo.countActiveMembers(db, club.id),
    userId ? clubsRepo.getMembership(db, club.id, userId) : null,
    views.joinPreview(db, club),
  ]);
  const { book, leader } = preview.read;

  return {
    code: params.code,
    signedIn: !!userId,
    // What they are invited to: the book it is reading now, and who leads it.
    book: book && { title: book.title, author: book.author, coverUrl: book.coverUrl },
    leader: leader && personName(leader),
    club: {
      slug: club.slug ?? club.id,
      name: club.name,
      description: club.description,
      // Joined on its own page, where the reader says they are 18 or older, agrees to its rules and answers its questions.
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
  const { code, club, memberCount, alreadyMember, isClub, signedIn, book, leader } = loaderData;
  const next = new URLSearchParams({ next: `/join/${code}` });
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
      <Container className="cap-text cap-stack fx-invite" data-align="center" data-gap="7">
        <div className="cap-stack" data-gap="4" data-align="center">
          <div className="cap-stack" data-gap="3" data-align="center">
            <p className="fx-ui-dim">You have been invited to</p>
            <h1 className="fx-title-1">{club.name}</h1>
          </div>
          {club.description ? <p className="cap-muted">{club.description}</p> : null}
          {leader || memberCount > 1 ? (
            <p className="fx-ui-dim">
              {[
                leader ? `Led by ${leader}` : null,
                memberCount > 1 ? count(memberCount, isClub ? "member" : "reader") : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
        </div>
        {book ? (
          <div className="fx-block fx-invite-book">
            <CoverImage src={book.coverUrl} alt="" fallbackLabel={book.title} sizes="7rem" />
            <div>
              <p className="fx-ui-dim">Reading now</p>
              <strong>{book.title}</strong>
              <span>{book.author}</span>
            </div>
          </div>
        ) : null}
        <div className="cap-stack fx-invite-go" data-gap="4" data-align="center">
          {!signedIn ? (
            <>
              <ButtonLink to={`/signup?${next}`} variant="primary">
                Create a free account to join
              </ButtonLink>
              <p className="fx-ui-dim">
                Already have an account?{" "}
                <Link to={`/login?${next}`} className="link">
                  Sign in
                </Link>
              </p>
            </>
          ) : alreadyMember ? (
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
            <p className="fx-ui" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
