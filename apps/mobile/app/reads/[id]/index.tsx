import { keys, useReadLive, useReadPage } from "@foxing/client";
import { personName, readLine } from "@foxing/client/read-words";
import { chapterLine } from "@foxing/client/talk-words";
import type * as W from "@foxing/types";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { BuyLinks, Join, Welcome } from "@/components/reads/join";
import { Line } from "@/components/reads/lead-ui";
import { Bell, Leave, Members } from "@/components/reads/members";
import { MeetingsPollsSection } from "@/components/reads/meetings-polls-section";
import { ThreadsSection } from "@/components/reads/threads-section";
import { Button } from "@/components/ui/button";
import { Ratings } from "@/components/reads/ratings";
import { ReadFrame } from "@/components/reads/read-frame";
import { SectionLabel } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { isNotFound } from "@/components/ui/error-state";
import { clubPath } from "@/lib/club-words";
import { useBookClubPage, useMayWrite } from "@foxing/client/book-clubs";
import { useWriterInstead } from "@/components/writers/use-writer-instead";
import { usePriceLine } from "@/lib/store";
import { bookPath } from "@/lib/forum-words";

const ROW =
  "flex-row items-center justify-between p-3 mb-2 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark";

const day = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** A read: to a person without a seat, what it is and how to join; to its seats, the chapters and the talk. */
export default function ReadScreen() {
  const colors = useColors();
  const router = useRouter();
  const { id, code } = useLocalSearchParams<{ id: string; code?: string }>();
  const readPage = useReadPage(id ?? "", undefined, code);
  const linePrice = usePriceLine();
  const isClub = useBookClubPage(id ?? "", undefined, code, readPage.isError);

  const writer = useWriterInstead(readPage, id ?? "");

  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };

  // A notification or an old link may name a book club by a read's address, which answers not found for a club.
  if (readPage.isError && isNotFound(readPage.error) && isClub.data)
    return <Redirect href={clubPath(isClub.data.club.id, code) as never} />;
  if (writer.path) return <Redirect href={writer.path as never} />;

  return (
    <ReadFrame
      query={
        isClub.isPending && readPage.isError ? { ...writer.query, isPending: true } : writer.query
      }
      notFound="We couldn't find that read."
      title={(page) => page.read.title}
      refresh={[keys.readPages]}
    >
      {(page) => {
        const { read } = page;
        return (
          <>
            {read.club ? <ClubLink club={read.club} words={`Part of ${read.club.name}`} /> : null}
            {read.book ? (
              <Text
                accessibilityRole="link"
                onPress={() => router.push(bookPath(read.book!) as never)}
                style={{ fontFamily: Fonts.body, fontSize: 15, color: colors.textPrimary }}
              >
                {read.book.title}
                <Text style={{ color: colors.textTertiary }}> by {read.book.author}</Text>
              </Text>
            ) : null}
            {read.about ? (
              <Text
                style={{
                  fontFamily: Fonts.body,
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
                onPress={() => router.push(`/u/${read.leader!.username}` as never)}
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
      onPress={() => router.push(clubPath(club.id) as never)}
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
        url={`https://foxing.app/reads/${read.slug ?? read.id}`}
        memberApproval={page.memberApproval}
        seat={page.seat}
        code={code}
      />
      <BuyLinks label="Get the book" links={page.buys} />
      <SectionLabel style={{ marginTop: 20, marginBottom: 10 }}>Chapters</SectionLabel>
      {page.chapters.map((c) => (
        <View key={c.chapterId} className={ROW}>
          <Text
            style={{ flex: 1, fontFamily: Fonts.body, fontSize: 15, color: colors.textPrimary }}
          >
            {c.title}
          </Text>
          {c.opensAt ? (
            <Text style={{ fontFamily: Fonts.mono, fontSize: 11, color: colors.textTertiary }}>
              {day(c.opensAt)}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function ChapterRow({
  chapter: c,
  seats,
  onOpen,
}: {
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
        ? day(c.opensAt)
        : "No date yet";
  const group = chapterLine(c, seats);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !c.isOpen }}
      accessibilityLabel={[c.title, state, group].filter(Boolean).join(", ")}
      disabled={!c.isOpen}
      onPress={onOpen}
      className={ROW}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          style={{
            fontFamily: Fonts.body,
            fontSize: 15,
            color: c.isOpen ? colors.textPrimary : colors.textTertiary,
          }}
        >
          {c.title}
        </Text>
        {group ? <Line tone="dim">{group}</Line> : null}
      </View>
      <Text style={{ fontFamily: Fonts.mono, fontSize: 11, color: colors.textTertiary }}>
        {state}
      </Text>
    </Pressable>
  );
}

function SeatRead({ page }: { page: W.ReadSeatPage }) {
  const colors = useColors();
  const router = useRouter();
  const { read, seat, chapters } = page;
  const leads = page.leading !== null;
  const mayWrite = useMayWrite(seat);
  const canWrite = read.state !== "cancelled" && mayWrite; // codespell:ignore
  const { presence, connected } = useReadLive(read.id);
  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };
  return (
    <View style={{ marginTop: 4 }}>
      <Welcome id={read.id} joinedAt={seat.joinedAt} />
      <View className="flex-row flex-wrap items-center" style={{ gap: 12 }}>
        {read.book && read.bookKind !== "listing" ? (
          <Button
            label="Open the book"
            onPress={() => router.push(`/reader/${read.book!.id}` as never)}
          />
        ) : null}
        {read.book ? (
          <Button
            label="Our copy"
            quiet
            accessibilityLabel="Our copy, with everyone's notes"
            onPress={() => router.push(`/reads/${read.id}/keepsake` as never)}
          />
        ) : null}
        {leads ? (
          <Button
            label="Lead this read"
            quiet
            onPress={() => router.push(`/reads/${read.id}/lead` as never)}
          />
        ) : null}
        {connected ? (
          <Text style={small} accessibilityLiveRegion="polite">
            {presence.length} here now
          </Text>
        ) : null}
      </View>
      {seat.status === "past_due" ? (
        <Text style={[small, { color: colors.error, marginTop: 12 }]} accessibilityRole="alert">
          Your last payment for this seat did not go through. Your seat is kept while it is tried
          again.
        </Text>
      ) : null}

      <View
        className="flex-row items-center justify-between"
        style={{ marginTop: 20, marginBottom: 10 }}
      >
        <SectionLabel>Chapters</SectionLabel>
        {page.streak ? <Text style={small}>{page.streak} in a row on time</Text> : null}
      </View>
      {chapters.length === 0 ? <Text style={small}>No chapters are set yet.</Text> : null}
      {chapters.map((c) => (
        <ChapterRow
          key={c.chapterId}
          chapter={c}
          seats={read.seatsTaken}
          onOpen={() => router.push(`/reads/${read.id}/chapters/${c.chapterId}` as never)}
        />
      ))}

      <ThreadsSection readId={read.id} threads={page.threads} canWrite={canWrite} leads={leads} />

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
