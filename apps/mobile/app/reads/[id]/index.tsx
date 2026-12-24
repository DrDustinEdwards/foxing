import { webPage } from "@/lib/web-url";
import { keys, useReadLive, useReadPage } from "@foxing/client";
import { personName, readLine } from "@foxing/client/read-words";
import { chapterLine } from "@foxing/client/talk-words";
import type * as W from "@foxing/types";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { BuyLinks, Join, Welcome } from "@/components/reads/join";
import { Line, dayText } from "@/components/ui/form-parts";
import { Bell, Leave, Members } from "@/components/reads/members";
import { MeetingsPollsSection } from "@/components/reads/meetings-polls-section";
import { Muted } from "@/components/reads/posts";
import { ThreadsSection } from "@/components/reads/threads-section";
import { Button } from "@/components/ui/button";
import { CardRow, CardRows } from "@/components/ui/card-rows";
import { Ratings } from "@/components/reads/ratings";
import { ReadFrame } from "@/components/reads/read-frame";
import { Title } from "@/components/ui/title";
import { NextMeeting, WhereEveryoneIs } from "@/components/reads/club-top";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { isNotFound } from "@/components/ui/error-state";
import { clubPath } from "@/lib/club-words";
import { useBookClubPage, useMutedUntil } from "@foxing/client/book-clubs";
import { useWriterInstead } from "@/components/writers/use-writer-instead";
import { usePriceLine } from "@/lib/store";
import { bookPath } from "@/lib/book-path";

/** A read: to a person without a seat, what it is and how to join; to its seats, the chapters and the talk. */
export default function ReadScreen() {
  const colors = useColors();
  const router = useRouter();
  const { id, code } = useLocalSearchParams<{ id: string; code?: string }>();
  const readPage = useReadPage(id ?? "", undefined, code);
  const linePrice = usePriceLine();
  // A notification or an old link may name a book club by a read's address, which answers not found for a club.
  const missing = isNotFound(readPage.error);
  const club = useBookClubPage(id ?? "", undefined, code, missing);

  const writer = useWriterInstead(readPage, id ?? "");

  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };

  if (missing && club.data) return <Redirect href={clubPath(club.data.club.id, code)} />;
  if (writer.path) return <Redirect href={writer.path} />;

  return (
    <ReadFrame
      query={missing && club.isPending ? { ...writer.query, isPending: true } : writer.query}
      notFound="We couldn't find that read."
      title={() => ""}
      refresh={[keys.readPages]}
    >
      {(page) => {
        const { read } = page;
        return (
          <>
            <Title size={48} style={{ marginBottom: 8 }}>
              {read.title}
            </Title>
            {read.club ? <ClubLink club={read.club} words={`Part of ${read.club.name}`} /> : null}
            {read.book ? (
              <Text
                accessibilityRole="link"
                onPress={() => router.push(bookPath(read.book!))}
                style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textPrimary }}
              >
                {read.book.title}
                <Text style={{ color: colors.textSecondary }}> by {read.book.author}</Text>
              </Text>
            ) : null}
            {read.about ? (
              <Text
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 15,
                  lineHeight: 22,
                  color: colors.textPrimary,
                  marginTop: 8,
                }}
              >
                {read.about}
              </Text>
            ) : null}
            <Text style={[small, { marginTop: 8 }]}>{readLine(read, linePrice(read.price))}</Text>
            {read.leader ? (
              <Text
                accessibilityRole="link"
                onPress={() => router.push(`/u/${read.leader!.username}`)}
                style={[small, { color: colors.brandText, paddingVertical: 8 }]}
              >
                About {personName(read.leader)}
              </Text>
            ) : null}
            {page.view === "seat" ? (
              <SeatRead page={page} />
            ) : (
              <PublicRead page={page} code={code} />
            )}
          </>
        );
      }}
    </ReadFrame>
  );
}

function ClubLink({ club, words }: { club: W.BookClubRef; words: string }) {
  const colors = useColors();
  const router = useRouter();
  return (
    <Text
      accessibilityRole="link"
      onPress={() => router.push(clubPath(club.id))}
      style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.brandText, paddingVertical: 8 }}
    >
      {words}
    </Text>
  );
}

function PublicRead({ page, code }: { page: W.ReadPublicPage; code?: string }) {
  const colors = useColors();
  const { read } = page;
  return (
    <View style={{ marginTop: 12 }}>
      <Join
        {...read}
        what="read"
        url={webPage(`reads/${read.slug ?? read.id}`)}
        memberApproval={page.memberApproval}
        seat={page.seat}
        code={code}
      />
      <BuyLinks label="Get the book" links={page.buys} />
      <Title size={32} style={{ marginTop: 20, marginBottom: 10 }}>
        Chapters
      </Title>
      <CardRows>
        {page.chapters.map((c, i) => (
          <CardRow key={c.chapterId} first={i === 0}>
            <Text
              style={{ flex: 1, fontFamily: Fonts.ui, fontSize: 15, color: colors.textPrimary }}
            >
              {c.title}
            </Text>
            {c.opensAt ? (
              <Text style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textSecondary }}>
                {dayText(c.opensAt)}
              </Text>
            ) : null}
          </CardRow>
        ))}
      </CardRows>
    </View>
  );
}

function ChapterRow({
  chapter: c,
  first,
  seats,
  onOpen,
}: {
  first: boolean;
  chapter: W.ReadPageChapter;
  seats: number;
  onOpen: () => void;
}) {
  const colors = useColors();
  const state = c.finishedAt
    ? "Finished"
    : c.isOpen
      ? "Open"
      : c.opensAt
        ? dayText(c.opensAt)
        : "No date yet";
  const group = chapterLine(c, seats);
  return (
    <CardRow
      first={first}
      accessibilityRole="button"
      accessibilityState={{ disabled: !c.isOpen }}
      accessibilityLabel={[c.title, state, group].filter(Boolean).join(", ")}
      disabled={!c.isOpen}
      onPress={onOpen}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          style={{
            fontFamily: Fonts.ui,
            fontSize: 15,
            color: c.isOpen ? colors.textPrimary : colors.textSecondary,
          }}
        >
          {c.title}
        </Text>
        {group ? <Line tone="dim">{group}</Line> : null}
      </View>
      <Text style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textSecondary }}>
        {state}
      </Text>
    </CardRow>
  );
}

/** The chapter the reader is on and the two after it; the rest a tap away. */
function SeatChapters({ page }: { page: W.ReadSeatPage }) {
  const colors = useColors();
  const router = useRouter();
  const [all, setAll] = useState(false);
  const { read, chapters } = page;
  const next = chapters.findIndex((c) => !c.finishedAt);
  const last = Math.max(0, chapters.length - 3);
  const from = next === -1 ? last : Math.min(next, last);
  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };
  return (
    <View>
      <View
        className="flex-row items-center justify-between"
        style={{ marginTop: 24, marginBottom: 10 }}
      >
        <Title size={32}>Chapters</Title>
        {page.streak ? <Text style={small}>{page.streak} in a row on time</Text> : null}
      </View>
      {chapters.length === 0 ? <Text style={small}>No chapters are set yet.</Text> : null}
      {chapters.length > 0 ? (
        <CardRows>
          {(all ? chapters : chapters.slice(from, from + 3)).map((c, i) => (
            <ChapterRow
              key={c.chapterId}
              chapter={c}
              first={i === 0}
              seats={read.seatsTaken}
              onOpen={() => router.push(`/reads/${read.id}/chapters/${c.chapterId}`)}
            />
          ))}
        </CardRows>
      ) : null}
      {chapters.length > 3 ? (
        <View className="flex-row" style={{ marginTop: 8 }}>
          <Button
            label={all ? "Show fewer" : `All ${chapters.length} chapters`}
            quiet
            onPress={() => setAll(!all)}
          />
        </View>
      ) : null}
    </View>
  );
}

function SeatRead({ page }: { page: W.ReadSeatPage }) {
  const colors = useColors();
  const router = useRouter();
  const { read, seat, chapters } = page;
  const leads = page.leading !== null;
  const mutedUntil = useMutedUntil(seat);
  const canWrite = read.state !== "cancelled" && mutedUntil === null; // codespell:ignore
  const { others, connected } = useReadLive(read.id);
  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };
  return (
    <View style={{ marginTop: 4 }}>
      <Welcome id={read.id} joinedAt={seat.joinedAt} />
      <Muted until={mutedUntil} />
      <View className="flex-row flex-wrap items-center" style={{ gap: 12 }}>
        {read.book && read.bookKind !== "listing" ? (
          <Button label="Open the book" onPress={() => router.push(`/reader/${read.book!.id}`)} />
        ) : null}
        {read.book ? (
          <Button
            label="Our copy"
            quiet
            accessibilityLabel="Our copy, with everyone's notes"
            onPress={() => router.push(`/reads/${read.id}/keepsake`)}
          />
        ) : null}
        {leads ? (
          <Button
            label="Lead this read"
            quiet
            onPress={() => router.push(`/reads/${read.id}/lead`)}
          />
        ) : null}
        {connected && others > 0 ? (
          <Text style={small} accessibilityLiveRegion="polite">
            {others === 1 ? "1 other person" : `${others} others`} here now
          </Text>
        ) : null}
      </View>
      {seat.status === "past_due" ? (
        <Text style={[small, { color: colors.error, marginTop: 12 }]} accessibilityRole="alert">
          Your last payment for this seat did not go through. Your seat is kept while it is tried
          again.
        </Text>
      ) : null}

      <NextMeeting
        readId={read.id}
        meetings={page.meetings}
        coverUrl={read.coverUrl}
        owner={seat.role === "owner"}
      />
      {read.book ? (
        <WhereEveryoneIs readId={read.id} bookId={read.book.id} chapters={chapters} />
      ) : null}

      <ThreadsSection
        readId={read.id}
        threads={page.threads}
        nextCursor={page.nextCursor}
        canWrite={canWrite}
        leads={leads}
      />

      <SeatChapters page={page} />

      <MeetingsPollsSection
        readId={read.id}
        meetings={page.meetings}
        polls={page.polls}
        leads={leads}
        owner={seat.role === "owner"}
        canMeet={leads && canWrite}
        canPoll={leads && canWrite}
      />

      <Members readId={read.id} title="Readers" />
      <Ratings readId={read.id} />
      <Bell readId={read.id} notify={seat.notify} />
      {seat.role === "owner" ? null : (
        <Leave readId={read.id} label="Leave this read" order={seat.order} price={read.price} />
      )}
    </View>
  );
}
