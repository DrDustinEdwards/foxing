import { keys, useJoinByCode, useJoinRead, useLeaveRead, useReadLive } from "@foxing/client";
import { useBookClubPage } from "@foxing/client/book-clubs";
import { SEAT_ROLE } from "@foxing/client/lead";
import { personName } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Share, Text, View } from "react-native";
import { ClubLeading, type ClubLeaderPage } from "@/components/clubs/club-leading";
import { LeadPeople } from "@/components/reads/lead-people";
import { Line, Problem, confirmAct } from "@/components/reads/lead-ui";
import { ListCard } from "@/components/reads/list-card";
import { MeetingsPollsSection } from "@/components/reads/meetings-polls-section";
import { NewThreadSheet } from "@/components/reads/new-thread-sheet";
import { ReadFrame } from "@/components/reads/read-frame";
import { ThreadRow } from "@/components/reads/thread-row";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";
import { authClient } from "@/lib/api";
import { memberCount, readRow } from "@/lib/club-words";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { useSeatLink } from "@/lib/store";
import { bookClubUrl } from "@/lib/web-url";

const LABEL = { marginTop: 24, marginBottom: 10 };

/** A book club: to a person who is not in it, what it is and how to join; to its members, its books, its people and its talk. */
export default function ClubScreen() {
  const colors = useColors();
  const router = useRouter();
  const { id, code } = useLocalSearchParams<{ id: string; code?: string }>();
  const clubPage = useBookClubPage(id ?? "", undefined, code);

  return (
    <ReadFrame
      query={clubPage}
      notFound="We couldn't find that book club."
      title={(page) => page.club.name}
      refresh={[keys.reads]}
    >
      {(page) => {
        const { club } = page;
        return (
          <>
            {club.about ? (
              <Text
                style={{
                  fontFamily: Fonts.body,
                  fontSize: 15,
                  lineHeight: 22,
                  color: colors.textPrimary,
                }}
              >
                {club.about}
              </Text>
            ) : null}
            <Line style={{ marginTop: 8 }}>{memberCount(club.memberCount)}</Line>
            {club.leader ? (
              <Text
                accessibilityRole="link"
                onPress={() => router.push(`/u/${club.leader!.username}` as never)}
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 13,
                  color: colors.brandText,
                  paddingVertical: 8,
                }}
              >
                Led by {personName(club.leader)}
              </Text>
            ) : null}
            {page.view === "member" ? (
              <MemberClub page={page} />
            ) : (
              <>
                <Join page={page} code={code} />
                <Reads label="Now reading" reads={club.reading} none="Between books" />
              </>
            )}
          </>
        );
      }}
    </ReadFrame>
  );
}

/** Some of the club's reads under one heading. A club's reads are free unless their leader set a price, shown only where it may be. */
function Reads({ label, reads, none }: { label: string; reads: W.ReadCard[]; none?: string }) {
  const seatLink = useSeatLink();
  if (reads.length === 0 && !none) return null;
  return (
    <View>
      <SectionLabel style={LABEL}>{label}</SectionLabel>
      {reads.length === 0 ? <Line size={14}>{none}</Line> : null}
      {reads.map((read) => (
        <ListCard key={read.id} row={readRow(read, seatLink)} />
      ))}
    </View>
  );
}

const WAITING: Partial<Record<W.SeatStatus, string>> = {
  requested: "Asked to join. The leader has not answered yet.",
  banned: "You cannot join this club.",
};

/** Joining a club, straight in or by way of its leader. A link-only club is joined with the code that opened it. */
function Join({ page, code }: { page: W.BookClubPublicPage; code?: string }) {
  const { club, seat } = page;
  const join = useJoinRead();
  const byCode = useJoinByCode();
  const waiting = seat ? WAITING[seat.status] : undefined;
  const invited = seat?.status === "invited";
  if (waiting) return <Line size={14}>{waiting}</Line>;
  if (!club.canJoin && !invited) return <Line size={14}>This club is not taking new members.</Line>;
  return (
    <View style={{ gap: 8, marginTop: 4 }}>
      <Button
        label={
          invited ? "Accept the invitation" : club.memberApproval ? "Ask to join" : "Join this club"
        }
        disabled={join.pending || byCode.pending}
        onPress={() => (code ? byCode.fire({ code }) : join.fire({ readId: club.id }))}
      />
      <Problem error={join.error ?? byCode.error} />
    </View>
  );
}

/** One member, as another member sees them: the name opens their profile. */
function Member({ person }: { person: W.ReadPerson }) {
  const router = useRouter();
  const { profile } = person;
  return (
    <Pressable
      accessibilityRole="link"
      disabled={!profile}
      onPress={() => router.push(`/u/${profile!.username}` as never)}
      className="flex-row items-center"
      style={{ gap: 10, paddingVertical: 6 }}
    >
      <Avatar profile={profile} size={32} />
      <Line tone="strong" size={15}>
        {personName(profile)}
        {SEAT_ROLE[person.role] ? (
          <Line tone="dim" size={15}>{` · ${SEAT_ROLE[person.role]}`}</Line>
        ) : null}
      </Line>
    </Pressable>
  );
}

function MemberClub({ page }: { page: W.BookClubMemberPage }) {
  const router = useRouter();
  const { club, seat, leading } = page;
  const viewerId = authClient.useSession().data?.user.id ?? null;
  const [now] = useState(() => Date.now());
  const muted = seat.mutedUntil !== null && seat.mutedUntil > now;
  // What the leader lets members do; the leaders do all of it.
  const may = (what: W.ClubMemberCan) =>
    !muted && (leading !== null || club.memberCan.includes(what));
  const leave = useLeaveRead();
  useReadLive(club.id);
  const [writing, setWriting] = useState(false);
  const openThread = (threadId: string) => {
    setWriting(false);
    router.push(`/reads/thread/${threadId}` as never);
  };
  const more = page.people.people.length < club.memberCount;

  return (
    <View>
      {leading ? <ClubLeading page={page as ClubLeaderPage} viewerId={viewerId} /> : null}
      {!leading && club.visibility === "public" ? (
        <Button
          label="Share"
          quiet
          onPress={() => void Share.share({ message: `https://${bookClubUrl(club)}` })}
        />
      ) : null}

      <Reads label="Now reading" reads={club.reading} none="Between books" />
      <Reads label="Read before" reads={page.readBefore} />

      <SectionLabel style={LABEL}>Members</SectionLabel>
      {leading ? (
        <LeadPeople
          club
          page={{ read: club, leading, chapters: [] }}
          isLeader={seat.role === "owner"}
          viewerId={viewerId}
        />
      ) : (
        <>
          {page.people.people.map((p) => (
            <Member key={p.userId} person={p} />
          ))}
          {more ? (
            <Line tone="dim">and {club.memberCount - page.people.people.length} more</Line>
          ) : null}
        </>
      )}

      <SectionLabel style={LABEL}>Club talk</SectionLabel>
      {page.threads.length === 0 ? <Line>No threads yet.</Line> : null}
      {page.threads.map((t) => (
        <ThreadRow key={t.id} thread={t} onOpen={() => openThread(t.id)} />
      ))}
      {may("post") ? <Button label="New thread" quiet onPress={() => setWriting(true)} /> : null}

      <MeetingsPollsSection
        readId={club.id}
        meetings={page.meetings}
        polls={page.polls}
        leads={leading !== null}
        adds={may("schedule")}
        pollAdds={may("poll")}
        viewerId={viewerId}
      />

      {seat.role === "owner" ? null : (
        <View style={{ marginTop: 24, gap: 8 }}>
          <Button
            label="Leave club"
            quiet
            disabled={leave.pending}
            onPress={() =>
              confirmAct({
                title: "Leave this club?",
                body: ["You also leave the books it is reading now."],
                action: "Leave",
                cancelLabel: "Stay",
                destructive: true,
                perform: () => leave.fire({ readId: club.id }),
              })
            }
          />
          <Problem error={leave.error} />
        </View>
      )}

      <NewThreadSheet
        visible={writing}
        clubId={club.id}
        onClose={() => setWriting(false)}
        onPosted={openThread}
      />
    </View>
  );
}
