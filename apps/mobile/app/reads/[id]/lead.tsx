import { keys, usePublishRead, useReadPage } from "@foxing/client";
import { type LeaderPage, leadFacts } from "@foxing/client/lead";
import type { ReadLeading, ReadState } from "@foxing/types";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { LeadEarnings } from "@/components/lead/lead-earnings";
import { LeadDetails } from "@/components/reads/lead-details";
import { LeadPeople } from "@/components/reads/lead-people";
import { LeadReports } from "@/components/reads/lead-reports";
import { LeadSchedule } from "@/components/reads/lead-schedule";
import { Line, Problem } from "@/components/reads/lead-ui";
import { ReadFrame } from "@/components/reads/read-frame";
import { Button } from "@/components/ui/button";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { useColors } from "@/constants/colors";
import { authClient } from "@/lib/api";

const STATE: Record<ReadState, string> = {
  draft: "Draft: only you see it",
  open: "Published: the first chapter has not opened",
  running: "Running",
  finished: "Finished",
  cancelled: "Canceled", // codespell:ignore
};

const NEEDS: Record<ReadLeading["publishNeeds"][number], string> = {
  book: "Choose its book, under Details.",
  not_in_select:
    "On the website, say on your book's page that it is not in Amazon's KDP Select, which allows it nowhere else.",
  chapters: "Add its chapters, under Schedule.",
  payouts: "A read with a price needs your payouts set up.",
  adult: "A read with a price needs you to confirm you are 18 or over, under Payouts.",
};

const CARD =
  "p-3 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark";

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
  const router = useRouter();
  return (
    <View className={CARD} style={{ gap: 8, marginTop: 16 }}>
      {needs.length > 0 ? (
        <>
          <Line tone="strong" size={14}>
            Before you can publish:
          </Line>
          {needs.map((need) => (
            <Line key={need}>{NEEDS[need]}</Line>
          ))}
          {needs.includes("payouts") || needs.includes("adult") ? (
            <Button label="Payouts" quiet onPress={() => router.push("/payouts" as never)} />
          ) : null}
        </>
      ) : (
        <Line tone="strong" size={14}>
          Ready. Publishing opens it to readers; after that its book stays.
        </Line>
      )}
      {undated > 0 ? (
        <Line tone="crit">
          {undated} {undated === 1 ? "chapter has" : "chapters have"} no date yet and will not open
          until given one, under Schedule.
        </Line>
      ) : null}
      <Button
        label={publish.pending ? "Publishing..." : "Publish"}
        disabled={needs.length > 0 || publish.pending}
        onPress={() => publish.fire({ readId })}
      />
      <Problem error={publish.error} />
    </View>
  );
}

type Tab = "schedule" | "people" | "reports" | "details" | "earnings";

function Lead({ page }: { page: LeaderPage }) {
  const colors = useColors();
  const router = useRouter();
  const viewerId = authClient.useSession().data?.user.id ?? null;
  const [tab, setTab] = useState<Tab>("schedule");
  const { read, leading } = page;
  const { isLeader, earns, undated } = leadFacts(page);
  const state = STATE[read.state === "finished" && !read.finishedAt ? "running" : read.state];

  return (
    <>
      <Line tone="dim">
        {state} · {read.seatsTaken} {read.seatsTaken === 1 ? "seat" : "seats"} taken
        {read.publishedAt ? " · " : null}
        {read.publishedAt ? (
          <Text
            accessibilityRole="link"
            style={{ color: colors.brandText }}
            onPress={() => router.push(`/reads/${read.id}` as never)}
          >
            See it as a reader
          </Text>
        ) : null}
      </Line>

      {read.state === "draft" && isLeader ? (
        <Publish readId={read.id} needs={leading.publishNeeds} undated={undated} />
      ) : null}

      <UnderlineTabs
        className="flex-row mt-4 mb-4"
        tabs={[
          { key: "schedule", label: "Schedule" },
          { key: "people", label: leading.waiting ? `People (${leading.waiting})` : "People" },
          {
            key: "reports",
            label: leading.openReports ? `Reports (${leading.openReports})` : "Reports",
          },
          { key: "details", label: "Details" },
          ...(earns ? [{ key: "earnings" as const, label: "Earnings" }] : []),
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === "schedule" ? <LeadSchedule page={page} isLeader={isLeader} /> : null}
      {tab === "people" ? <LeadPeople page={page} isLeader={isLeader} viewerId={viewerId} /> : null}
      {tab === "reports" ? <LeadReports readId={read.id} /> : null}
      {tab === "details" ? <LeadDetails page={page} isLeader={isLeader} /> : null}
      {tab === "earnings" && earns ? <LeadEarnings readId={read.id} /> : null}
    </>
  );
}

/** A read as the people leading it work on it: its schedule, its people and its details. */
export default function LeadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const readPage = useReadPage(id ?? "");
  return (
    <ReadFrame
      query={readPage}
      notFound="We couldn't find that read."
      title={(page) => page.read.title}
      refresh={[keys.reads, keys.earnings]}
      keyboard
    >
      {(page) =>
        // The leader may take the role away, or end this person's seat, while the screen is open.
        page.view === "seat" && page.leading ? (
          <Lead page={page as LeaderPage} />
        ) : (
          <Line size={15}>You no longer lead this read.</Line>
        )
      }
    </ReadFrame>
  );
}
