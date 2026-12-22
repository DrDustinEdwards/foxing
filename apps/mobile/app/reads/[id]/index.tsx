import {
  useJoinByCode,
  useJoinRead,
  useLeaveRead,
  useMe,
  useReadLive,
  useReadPage,
} from "@foxing/client";
import { personName, readLine } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Linking, Pressable, Text, View } from "react-native";
import { MeetingsPollsSection } from "@/components/reads/meetings-polls-section";
import { NewThreadSheet } from "@/components/reads/new-thread-sheet";
import { ThreadRow } from "@/components/reads/thread-row";
import { Button } from "@/components/ui/button";
import { ReadFrame } from "@/components/reads/read-frame";
import { SectionLabel } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { keys } from "@foxing/client";
import { isNotFound } from "@/components/ui/error-state";
import { clubPath } from "@/lib/club-words";
import { useBookClubPage } from "@foxing/client/book-clubs";
import { useSeatLink } from "@/lib/store";
import { useConfirmAdultHere } from "@/lib/store-age";
import { webUrlOrNull } from "@/lib/web-url";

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
  const seatLink = useSeatLink();
  const isClub = useBookClubPage(id ?? "", undefined, code, readPage.isError);

  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };

  // A notification or an old link may name a book club by a read's address, which answers not found for a club.
  if (readPage.isError && isNotFound(readPage.error) && isClub.data)
    return <Redirect href={clubPath(isClub.data.club.id, code) as never} />;

  return (
    <ReadFrame
      query={isClub.isPending && readPage.isError ? { ...readPage, isPending: true } : readPage}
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
                onPress={() => router.push(`/book/${read.book!.slug}` as never)}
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
            <Text style={[small, { marginTop: 8 }]}>{readLine(read, seatLink)}</Text>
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

const WAITING: Partial<Record<W.SeatStatus, string>> = {
  requested: "You asked to join. The leader has not answered yet.",
  waitlisted: "You are on the waiting list.",
  banned: "You cannot join this read.",
};

/** Joining a free read, straight in or by way of the leader. A seat with a price is sold on the website, never here. */
function Join({ page, code }: { page: W.ReadPublicPage; code?: string }) {
  const colors = useColors();
  const { read, seat } = page;
  const join = useJoinRead();
  const byCode = useJoinByCode();
  const seatLink = useSeatLink();
  const adult = !!useMe().data?.profile?.adultConfirmedAt;
  const confirmAdult = useConfirmAdultHere();
  const line = { fontFamily: Fonts.body, fontSize: 14, color: colors.textSecondary };

  const waiting = seat ? WAITING[seat.status] : undefined;
  if (waiting) return <Text style={line}>{waiting}</Text>;
  const invited = seat?.status === "invited";
  if (!read.canJoin && !invited && seat?.status !== "pending_payment")
    return <Text style={line}>This read is not taking new readers.</Text>;
  if (read.price && read.price.kind !== "group") {
    // Where the store allows it, the read's own page on the website; anywhere else, nothing about buying at all.
    return seatLink ? (
      <Button
        label="See this read on foxing.app"
        onPress={() => void Linking.openURL(`https://foxing.app/reads/${read.slug ?? read.id}`)}
      />
    ) : (
      <Text style={line}>This read cannot be joined in the app.</Text>
    );
  }
  // A read for adults is joined only after the one-time confirm; the server refuses it where the app store says under 18.
  if (read.adultsOnly && !adult)
    return (
      <View style={{ gap: 8 }}>
        <Text style={line}>This read is for adults. Joining it needs you to be 18 or over.</Text>
        <Button
          label="I am 18 or over"
          disabled={confirmAdult.pending}
          onPress={() => void confirmAdult.fire()}
        />
        {confirmAdult.error ? (
          <Text style={[line, { color: colors.error }]}>{confirmAdult.error}</Text>
        ) : null}
      </View>
    );
  return (
    <View style={{ gap: 8 }}>
      <Button
        label={
          invited ? "Accept the invitation" : page.memberApproval ? "Ask to join" : "Join this read"
        }
        disabled={join.pending || byCode.pending}
        onPress={() => (code ? byCode.fire({ code }) : join.fire({ readId: read.id }))}
      />
      {(join.error ?? byCode.error) ? (
        <Text style={[line, { color: colors.error }]}>{join.error ?? byCode.error}</Text>
      ) : null}
      {/* A club's read is joined by joining its club. */}
      {read.club && (join.error ?? byCode.error) ? (
        <ClubLink club={read.club} words={`Go to ${read.club.name}`} />
      ) : null}
    </View>
  );
}

function PublicRead({ page, code }: { page: W.ReadPublicPage; code?: string }) {
  const colors = useColors();
  return (
    <View style={{ marginTop: 12 }}>
      <Join page={page} code={code} />
      {page.buys.length > 0 ? (
        <Text
          style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary, marginTop: 12 }}
        >
          Get the book:{" "}
          {page.buys.map((b, i) => (
            <Text key={b.url}>
              {i > 0 ? " · " : ""}
              <Text
                accessibilityRole="link"
                style={{ color: colors.brandText }}
                onPress={() => {
                  const url = webUrlOrNull(b.url);
                  if (url) void Linking.openURL(url);
                }}
              >
                {b.label}
              </Text>
            </Text>
          ))}
        </Text>
      ) : null}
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

function ChapterRow({ chapter: c, onOpen }: { chapter: W.ReadChapterItem; onOpen: () => void }) {
  const colors = useColors();
  const state = c.finishedAt
    ? "Finished"
    : c.isOpen
      ? "Open"
      : c.opensAt
        ? day(c.opensAt)
        : "No date yet";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !c.isOpen }}
      accessibilityLabel={`${c.title}, ${state}`}
      disabled={!c.isOpen}
      onPress={onOpen}
      className={ROW}
    >
      <Text
        style={{
          flex: 1,
          fontFamily: Fonts.body,
          fontSize: 15,
          color: c.isOpen ? colors.textPrimary : colors.textTertiary,
        }}
      >
        {c.title}
      </Text>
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
  const [now] = useState(() => Date.now());
  const muted = seat.mutedUntil !== null && seat.mutedUntil > now;
  const canWrite = read.state !== "cancelled" && !muted; // codespell:ignore
  const leave = useLeaveRead();
  const { presence, connected } = useReadLive(read.id);
  const [sheet, setSheet] = useState<"thread" | null>(null);
  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };
  const openThread = (threadId: string) => {
    setSheet(null);
    router.push(`/reads/thread/${threadId}` as never);
  };

  return (
    <View style={{ marginTop: 4 }}>
      <View className="flex-row flex-wrap items-center" style={{ gap: 12 }}>
        {read.book && read.bookKind !== "listing" ? (
          <Button
            label="Open the book"
            onPress={() => router.push(`/reader/${read.book!.id}` as never)}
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
          onOpen={() => router.push(`/reads/${read.id}/chapters/${c.chapterId}` as never)}
        />
      ))}

      <SectionLabel style={{ marginTop: 20, marginBottom: 10 }}>Talk</SectionLabel>
      {page.threads.length === 0 ? <Text style={small}>No threads yet.</Text> : null}
      {page.threads.map((t) => (
        <ThreadRow key={t.id} thread={t} onOpen={() => openThread(t.id)} />
      ))}
      {canWrite ? (
        <View className="flex-row" style={{ marginTop: 8 }}>
          <Button label="New thread" quiet onPress={() => setSheet("thread")} />
        </View>
      ) : null}

      <MeetingsPollsSection
        readId={read.id}
        meetings={page.meetings}
        polls={page.polls}
        leads={leads}
      />

      {seat.role === "owner" ? null : (
        <View style={{ marginTop: 24, gap: 8 }}>
          <Button
            label="Leave this read"
            quiet
            disabled={leave.pending}
            onPress={() =>
              Alert.alert("Leave this read?", undefined, [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Leave",
                  style: "destructive",
                  onPress: () => leave.fire({ readId: read.id }),
                },
              ])
            }
          />
          {leave.error ? <Text style={[small, { color: colors.error }]}>{leave.error}</Text> : null}
        </View>
      )}

      <NewThreadSheet
        visible={sheet === "thread"}
        clubId={read.id}
        onClose={() => setSheet(null)}
        onPosted={openThread}
      />
    </View>
  );
}
