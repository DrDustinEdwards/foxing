import { usePublishRead, useReadPage } from "@foxing/client";
import type { ReadLeading, ReadState } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "capsomer/react/tabs";
import { PageShell } from "~/components/page-shell";
import { LeadDetails } from "~/components/reads/lead-details";
import { LeadPeople } from "~/components/reads/lead-people";
import { LeadSchedule } from "~/components/reads/lead-schedule";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { type LeaderPage, loadLeaderPage } from "~/lib/reads.server";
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
  payouts: (
    <>
      A read with a price needs your payouts set up, in <Link to="/settings">Settings</Link>.
    </>
  ),
  adult: "A read with a price needs you to confirm you are 18 or over.",
};

function Publish({ readId, needs }: { readId: string; needs: ReadLeading["publishNeeds"] }) {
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
  const { intros, isLeader, viewerId } = loaderData;
  // The loader let only a leader in, and every write here leaves them one.
  const page = useReadPage(params.slug, loaderData.page).data as LeaderPage;
  const { read, leading } = page;
  // The read's own page still lives under /clubs; that address will redirect when it moves.
  const path = `/clubs/${read.slug ?? read.id}`;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="6">
        <div className="cap-stack" data-gap="2">
          <h1 className="cap-title" data-size="1">
            {read.title}
          </h1>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {STATE[read.state]} · {read.seatsTaken} {read.seatsTaken === 1 ? "seat" : "seats"} taken
            {read.state === "draft" ? null : (
              <>
                {" · "}
                <Link to={path}>See it as a reader</Link>
              </>
            )}
          </p>
        </div>

        {read.state === "draft" && isLeader ? (
          <Publish readId={read.id} needs={leading.publishNeeds} />
        ) : null}

        <Tabs defaultValue="schedule">
          <TabsList aria-label="Lead this read">
            <TabsTrigger value="schedule">Schedule</TabsTrigger>
            <TabsTrigger value="people" count={leading.waiting || undefined}>
              People
            </TabsTrigger>
            <TabsTrigger value="details">Details</TabsTrigger>
          </TabsList>
          <TabsContent value="schedule">
            <LeadSchedule page={page} intros={intros} />
          </TabsContent>
          <TabsContent value="people">
            <LeadPeople page={page} isLeader={isLeader} viewerId={viewerId} />
          </TabsContent>
          <TabsContent value="details">
            <LeadDetails page={page} isLeader={isLeader} />
          </TabsContent>
        </Tabs>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
