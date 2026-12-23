import { usePublishRead, useReadPage } from "@foxing/client";
import { type LeaderPage, leadFacts } from "@foxing/client/lead";
import type { ReadLeading, ReadState } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "capsomer/react/tabs";
import { PageShell } from "~/components/page-shell";
import { LeadEarnings } from "~/components/reads/lead-earnings";
import { LeadDetails } from "~/components/reads/lead-details";
import { LeadPeople } from "~/components/reads/lead-people";
import { LeadReports } from "~/components/reads/lead-reports";
import { LeadSchedule } from "~/components/reads/lead-schedule";
import { Container, EmptyState, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { loadLeaderPage } from "~/lib/reads.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/read-lead";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  return loadLeaderPage(context.get(cloudflareContext).env, request, params.slug);
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`Lead ${loaderData?.page.read.title ?? "a read"} | Foxing`);
}

const STATE: Record<ReadState, string> = {
  draft: "Draft: only you see it",
  open: "Published: the first chapter has not opened",
  running: "Running",
  finished: "Finished",
  cancelled: "Canceled", // codespell:ignore
};

const NEEDS: Record<ReadLeading["publishNeeds"][number], React.ReactNode> = {
  book: "Choose its book, under Details.",
  chapters: "Add its chapters, under Schedule.",
  not_in_select: (
    <>
      Say on <Link to="/write">your book's page</Link> that it is not in Amazon's KDP Select, which
      allows it nowhere else.
    </>
  ),
  payouts: (
    <>
      A read with a price needs your <Link to="/payouts">payouts</Link> set up.
    </>
  ),
  adult: (
    <>
      A read with a price needs you to confirm you are 18 or older, under{" "}
      <Link to="/payouts">Payouts</Link>.
    </>
  ),
};

function Publish({
  readId,
  needs,
  undated,
}: {
  readId: string;
  needs: ReadLeading["publishNeeds"];
  /** Chapters in the read with no date: they would never open. */
  undated: number;
}) {
  const publish = usePublishRead();
  return (
    <section className="cap-card cap-stack" data-gap="3">
      {needs.length > 0 ? (
        <>
          <p className="cap-text">Before you can publish:</p>
          <ul className="cap-stack" data-gap="1">
            {needs.map((need) => (
              <li key={need} className="cap-text" data-size="small">
                {NEEDS[need]}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="cap-text">
          Ready. Publishing opens it to readers; after that its book stays.
        </p>
      )}
      {undated > 0 ? (
        <p className="cap-text" data-size="small" data-tone="crit">
          {undated} {undated === 1 ? "chapter has" : "chapters have"} no date yet and will not open
          until given one, under Schedule.
        </p>
      ) : null}
      <div>
        <button
          type="button"
          className="cap-btn"
          data-variant="primary"
          disabled={needs.length > 0 || publish.pending}
          onClick={() => publish.fire({ readId })}
        >
          {publish.pending ? "Publishing..." : "Publish"}
        </button>
      </div>
      <FormError error={publish.error} />
    </section>
  );
}

export default function ReadLead({ loaderData, params }: Route.ComponentProps) {
  const { intros, viewerId } = loaderData;
  const live = useReadPage(params.slug, loaderData.page).data;
  // The leader may take the role away, or end this person's seat, while the page is open.
  if (live.view !== "seat" || !live.leading) {
    return (
      <PageShell>
        <Container>
          <EmptyState title="You no longer lead this read." />
        </Container>
      </PageShell>
    );
  }
  const page = live as LeaderPage;
  const { read, leading } = page;
  const { isLeader, earns, undated } = leadFacts(page);
  const path = `/reads/${read.slug ?? read.id}`;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="6">
        <div className="cap-stack" data-gap="2">
          <h1 className="cap-title" data-size="1">
            {read.title}
          </h1>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {read.club ? (
              <>
                <Link to={`/clubs/${read.club.slug}`}>{read.club.name}</Link>
                {" · "}
              </>
            ) : null}
            {STATE[read.state === "finished" && !read.finishedAt ? "running" : read.state]} ·{" "}
            {read.seatsTaken} {read.seatsTaken === 1 ? "seat" : "seats"} taken
            {!read.publishedAt ? null : (
              <>
                {" · "}
                <Link to={path}>See it as a reader</Link>
              </>
            )}
          </p>
        </div>

        {read.state === "draft" && isLeader ? (
          <Publish readId={read.id} needs={leading.publishNeeds} undated={undated} />
        ) : null}

        <Tabs defaultValue="schedule">
          <TabsList aria-label="Lead this read">
            <TabsTrigger value="schedule">Schedule</TabsTrigger>
            <TabsTrigger value="people" count={leading.waiting || undefined}>
              People
            </TabsTrigger>
            <TabsTrigger value="reports" count={leading.openReports || undefined}>
              Reports
            </TabsTrigger>
            <TabsTrigger value="details">Details</TabsTrigger>
            {earns ? <TabsTrigger value="earnings">Earnings</TabsTrigger> : null}
          </TabsList>
          <TabsContent value="schedule">
            <LeadSchedule page={page} intros={intros} isLeader={isLeader} />
          </TabsContent>
          <TabsContent value="people">
            <LeadPeople page={page} isLeader={isLeader} viewerId={viewerId} />
          </TabsContent>
          <TabsContent value="reports">
            <LeadReports readId={read.id} />
          </TabsContent>
          {earns ? (
            <TabsContent value="earnings">
              <LeadEarnings readId={read.id} />
            </TabsContent>
          ) : null}
          <TabsContent value="details">
            <LeadDetails page={page} isLeader={isLeader} />
          </TabsContent>
        </Tabs>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
