import { MONEY_OPEN } from "@foxing/client/not-open";
import { keys, useReadLive } from "@foxing/client";
import { useBookClubPage, useMutedUntil } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import { GENRES } from "@foxing/types";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Text, View } from "react-native";
import { ClubLeading, type ClubLeaderPage } from "@/components/clubs/club-leading";
import { GiveSection } from "@/components/clubs/give-section";
import { ClubRecord, ClubWantList } from "@/components/clubs/club-shelf";
import { LeadEarnings } from "@/components/lead/lead-earnings";
import { BuyLinks, Join, Welcome } from "@/components/reads/join";
import { LeadPeople } from "@/components/reads/lead-people";
import { Line, LinkLine } from "@/components/ui/form-parts";
import { ListCard } from "@/components/reads/list-card";
import { MeetingsPollsSection } from "@/components/reads/meetings-polls-section";
import { Bell, Leave, Members } from "@/components/reads/members";
import { ReadFrame } from "@/components/reads/read-frame";
import { Muted } from "@/components/reads/posts";
import { ThreadsSection } from "@/components/reads/threads-section";
import { Button } from "@/components/ui/button";
import { SectionTitle, Title } from "@/components/ui/title";
import { NextMeeting } from "@/components/reads/club-top";
import { authClient } from "@/lib/api";
import { memberCount, readRow } from "@/lib/club-words";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { usePriceLine } from "@/lib/store";
import { shareText } from "@/lib/share-file";
import { webPage } from "@/lib/web-url";

const clubLink = (club: { id: string; slug: string | null }) =>
  webPage(`clubs/${club.slug ?? club.id}`);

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
      title={() => ""}
      refresh={[keys.reads, keys.earnings, keys.orders]}
      keyboard
    >
      {(page) => {
        const { club } = page;
        return (
          <>
            <Title size={48} style={{ marginBottom: 8 }}>
              {club.name}
            </Title>
            {club.about ? (
              <Text
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 15,
                  lineHeight: 22,
                  color: colors.textPrimary,
                }}
              >
                {club.about}
              </Text>
            ) : null}
            <Line style={{ marginTop: 8 }}>
              {memberCount(club.memberCount)}
              {club.isVerified ? " · Verified by Foxing" : ""}
            </Line>
            {club.leader ? (
              <LinkLine onPress={() => router.push(`/u/${club.leader!.username}`)}>
                Led by {personName(club.leader)}
              </LinkLine>
            ) : null}
            {club.websiteUrl ? (
              <BuyLinks
                label="Website"
                links={[{ url: club.websiteUrl, label: club.websiteUrl }]}
              />
            ) : null}
            {page.view === "member" ? (
              <MemberClub page={page} />
            ) : (
              <>
                {club.genres.length > 0 ? (
                  <Line tone="dim" style={{ marginBottom: 12 }}>
                    {GENRES.filter((g) => club.genres.includes(g.slug))
                      .map((g) => g.label)
                      .join(" · ")}
                  </Line>
                ) : null}
                <Join {...club} what="club" url={clubLink(club)} seat={page.seat} code={code} />
                <Reads label="Now reading" reads={club.reading} none="Between books" />
                <GetTheBooks page={page} />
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
  const linePrice = usePriceLine();
  if (reads.length === 0 && !none) return null;
  return (
    <View>
      <SectionTitle>{label}</SectionTitle>
      {reads.length === 0 ? <Line size={14}>{none}</Line> : null}
      {reads.map((read) => (
        <ListCard key={read.id} row={readRow(read, linePrice(read.price))} />
      ))}
    </View>
  );
}

/** Where to get what the club is reading: the club's own shop first. */
function GetTheBooks({ page: { club, getTheBook } }: { page: W.BookClubPage }) {
  const own = club.shopUrl ? [{ url: club.shopUrl, label: "The club's shop" }] : [];
  return getTheBook.map((book) => (
    <BuyLinks
      key={book.bookId}
      label={getTheBook.length === 1 ? "Get the book" : `Get ${book.title}`}
      links={[...own, ...book.links]}
    />
  ));
}

function MemberClub({ page }: { page: W.BookClubMemberPage }) {
  const { club, seat, leading } = page;
  const router = useRouter();
  const viewerId = authClient.useSession().data?.user.id ?? null;
  const mutedUntil = useMutedUntil(seat);
  const canWrite = mutedUntil === null;
  const leads = leading !== null;
  /** What the club lets every member do, and its leaders always. */
  const may = (what: W.ClubMemberCan) => canWrite && (leads || club.memberCan.includes(what));
  useReadLive(club.id);

  return (
    <View>
      <Welcome id={club.id} joinedAt={seat.joinedAt} />
      <Muted until={mutedUntil} />
      {leading ? <ClubLeading page={page as ClubLeaderPage} viewerId={viewerId} /> : null}
      <View className="flex-row flex-wrap" style={{ gap: 10, marginTop: 12 }}>
        {!leads && club.visibility === "public" ? (
          <Button label="Share" quiet onPress={() => shareText(clubLink(club))} />
        ) : null}
        <Button label="Our year" quiet onPress={() => router.push(`/clubs/${club.id}/year`)} />
      </View>

      <NextMeeting
        readId={club.id}
        owner={seat.role === "owner"}
        meetings={page.meetings}
        coverUrl={club.reading[0]?.coverUrl ?? null}
      />
      <Reads label="Now reading" reads={club.reading} none="Between books" />
      <GetTheBooks page={page} />

      <ThreadsSection
        readId={club.id}
        threads={page.threads}
        nextCursor={page.nextCursor}
        canWrite={may("post")}
        leads={leads}
      />

      <MeetingsPollsSection
        readId={club.id}
        meetings={page.meetings}
        polls={page.polls}
        leads={leads}
        member={viewerId}
        owner={seat.role === "owner"}
        canMeet={may("schedule")}
        canPoll={may("poll")}
      />

      <ClubWantList clubId={club.id} canWrite={canWrite} canPoll={may("poll")} />
      <ClubRecord clubId={club.id} />
      <Reads label="Read before" reads={page.readBefore} />

      {seat.role === "owner" || !MONEY_OPEN ? null : (
        <GiveSection readId={club.id} price={club.price} memberApproval={club.memberApproval} />
      )}
      {MONEY_OPEN && (seat.role === "owner" || seat.seesMoney) ? (
        <>
          <SectionTitle>Earnings</SectionTitle>
          <LeadEarnings readId={club.id} helper={seat.role !== "owner"} />
        </>
      ) : null}

      {leading ? (
        <>
          <SectionTitle>Members</SectionTitle>
          <LeadPeople
            club
            page={{ read: club, leading, chapters: [] }}
            isLeader={seat.role === "owner"}
            viewerId={viewerId}
          />
        </>
      ) : (
        <Members readId={club.id} title="Members" first={page.people} />
      )}
      <Bell readId={club.id} notify={seat.notify} />
      {seat.role === "owner" ? null : (
        <Leave
          readId={club.id}
          label="Leave this club"
          order={seat.order}
          price={club.price}
          note="Leaving also gives up your seat in what the club is reading."
        />
      )}
    </View>
  );
}
