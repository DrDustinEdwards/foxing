import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useBookNotes, useReadLive, useReadPeople } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import { useState } from "react";
import { View, Pressable, ActivityIndicator, useWindowDimensions } from "react-native";
import { X as XIcon, ChatCircleDots, UsersThree } from "phosphor-react-native";
import { ReportButton } from "@/components/safety/report-button";
import { Avatar } from "@/components/ui/avatar";
import { Byline } from "@/components/ui/byline";
import { CARD } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState, isNotFound } from "@/components/ui/error-state";
import { Heading, Line, ShowMore } from "@/components/ui/form-parts";
import { SPOILER_PROMPT } from "@/components/ui/spoiler-gate";
import { SegmentTabs } from "@/components/ui/segment-tabs";
import { useColors } from "@/constants/colors";
import { passageNotes } from "@/lib/passage-notes";
import { relativeTime } from "@/lib/relative-time";

const TABS = [
  { key: "discussion", label: "Discussion" },
  { key: "members", label: "Members" },
] as const;

// Not a Modal, so the reader canvas keeps receiving taps and swipes while the panel is open.
export function ClubPanelSheet({
  club,
  bookId,
  bookTitle,
  onOpenComment,
  onClose,
}: {
  club: { id: string; name: string };
  bookId: string;
  bookTitle: string;
  onOpenComment: (comment: W.ReadNote) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const { height } = useWindowDimensions();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("discussion");
  const layers = useBookNotes(bookId, club.id);
  const people = useReadPeople(club.id, "active");
  const online = useReadLive(club.id).presence;
  // Close friends' notes are not the read's.
  const comments = passageNotes(layers.data && { ...layers.data, friends: [] }, club.id).sort(
    (a, b) => b.createdAt - a.createdAt,
  );
  const members = people.data?.pages.flatMap((p) => p.people) ?? [];
  const query = tab === "discussion" ? layers : people;

  return (
    <SheetScaffold
      visible
      onClose={onClose}
      variant="panel"
      height={Math.round(height * 0.55)}
      contentContainerStyle={{ padding: 12, paddingBottom: 24, gap: 8 }}
      header={
        <>
          <View className="flex-row items-center px-4 pt-3 pb-2">
            <View style={{ flex: 1 }}>
              <Heading size={16}>{club.name}</Heading>
              <Line tone="dim" size={12} numberOfLines={1}>
                {bookTitle}
              </Line>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <XIcon color={colors.textPrimary} size={20} />
            </Pressable>
          </View>
          <SegmentTabs tabs={TABS} active={tab} onChange={setTab} />
        </>
      }
    >
      {query.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 32 }} />
      ) : !query.data || isNotFound(query.error) ? (
        <ErrorState query={query} />
      ) : tab === "discussion" ? (
        comments.length === 0 && !layers.data?.nextCursor ? (
          <EmptyState
            icon={<ChatCircleDots color={colors.brandUi} size={28} />}
            title="No discussion yet"
            body="Select a passage and choose Comment to start one."
          />
        ) : (
          [
            layers.data?.nextCursor ? (
              <Line key="more" tone="dim" size={12}>
                Not every note is shown here. Each chapter's page in the read has them all.
              </Line>
            ) : null,
            ...comments.map((c) => (
              <View key={c.id} className={`${CARD} p-3`}>
                <Byline
                  name={personName(c.author)}
                  meta={relativeTime(c.createdAt)}
                  action={
                    <ReportButton person={c.author} targetType="annotation" targetId={c.id} />
                  }
                />
                <Pressable accessibilityRole="button" onPress={() => onOpenComment(c)} hitSlop={4}>
                  <Line tone="strong" size={14} numberOfLines={2}>
                    {c.containsSpoilers ? SPOILER_PROMPT : c.body}
                  </Line>
                </Pressable>
              </View>
            )),
          ]
        )
      ) : members.length === 0 ? (
        <EmptyState icon={<UsersThree color={colors.brandUi} size={28} />} title="No members yet" />
      ) : (
        <>
          {members.map((m) => (
            <View
              key={m.userId}
              className={`${CARD} flex-row items-center p-3`}
              style={{ gap: 12 }}
            >
              <Avatar profile={m.profile} size={36} />
              <Line tone="strong" numberOfLines={1} style={{ flex: 1 }}>
                {personName(m.profile)}
              </Line>
              {online.includes(m.userId) ? <Line size={12}>Here now</Line> : null}
            </View>
          ))}
          <ShowMore list={people} />
        </>
      )}
    </SheetScaffold>
  );
}
