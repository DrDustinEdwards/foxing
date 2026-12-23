import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useBookNotes, useReadLive, useReadPeople } from "@foxing/client";
import type * as W from "@foxing/types";
import { useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { X as XIcon, ChatCircleDots } from "phosphor-react-native";
import { ReportButton } from "@/components/safety/report-button";
import { Avatar } from "@/components/ui/avatar";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { passageNotes } from "@/lib/passage-notes";

// Not a Modal, so the reader canvas keeps receiving taps and swipes while the panel is open.

interface ClubPanelSheetProps {
  visible: boolean;
  club: { id: string; name: string };
  bookId: string;
  bookTitle: string;
  onOpenComment: (comment: W.ReadNote) => void;
  onClose: () => void;
}

type Tab = "discussion" | "members";

export function ClubPanelSheet({
  visible,
  club,
  bookId,
  bookTitle,
  onOpenComment,
  onClose,
}: ClubPanelSheetProps) {
  const colors = useColors();
  const { height: screenHeight } = useWindowDimensions();
  const panelHeight = Math.round(screenHeight * 0.55);

  const [tab, setTab] = useState<Tab>("discussion");
  const layers = useBookNotes(bookId, club.id);
  const people = useReadPeople(club.id, "active");
  const live = useReadLive(visible ? club.id : null);
  const comments = passageNotes(layers.data, club.id)
    .filter((n) => n.readId === club.id)
    .sort((a, b) => b.createdAt - a.createdAt);
  const members = people.data?.pages.flatMap((p) => p.people) ?? [];
  const loading = tab === "discussion" ? layers.isPending : people.isPending;

  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      variant="panel"
      height={panelHeight}
      scroll={false}
      header={
        <>
          <View
            style={{
              alignSelf: "center",
              width: 36,
              height: 4,
              borderRadius: 2,
              backgroundColor: colors.borderSubtle,
              marginTop: 8,
            }}
          />
          <View
            className="flex-row items-center"
            style={{
              paddingHorizontal: 16,
              paddingTop: 10,
              paddingBottom: 6,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: Fonts.display,
                  fontSize: 16,
                  color: colors.textPrimary,
                }}
              >
                {club.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 12,
                  color: colors.textTertiary,
                  marginTop: 1,
                }}
              >
                {bookTitle}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close club panel"
              style={{ padding: 4 }}
            >
              <XIcon color={colors.textPrimary} size={20} />
            </Pressable>
          </View>

          <View
            className="flex-row"
            style={{
              paddingHorizontal: 12,
              borderBottomWidth: 1,
              borderBottomColor: colors.borderSubtle,
            }}
          >
            <TabButton
              label="Discussion"
              active={tab === "discussion"}
              onPress={() => setTab("discussion")}
            />
            <TabButton
              label="Members"
              active={tab === "members"}
              onPress={() => setTab("members")}
            />
          </View>
        </>
      }
    >
      {loading ? (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ActivityIndicator color={colors.brandUi} />
        </View>
      ) : tab === "discussion" ? (
        <DiscussionList comments={comments} onOpenComment={onOpenComment} />
      ) : (
        <MembersList members={members} online={new Set(live.presence)} />
      )}
    </SheetScaffold>
  );
}

function TabButton({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderBottomWidth: 2,
        borderBottomColor: active ? colors.brandUi : "transparent",
        marginBottom: -1,
      }}
    >
      <Text
        style={{
          fontFamily: Fonts.uiMedium,
          fontSize: 13,
          color: active ? colors.brandText : colors.textSecondary,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function DiscussionList({
  comments,
  onOpenComment,
}: {
  comments: W.ReadNote[];
  onOpenComment: (c: W.ReadNote) => void;
}) {
  const colors = useColors();
  if (comments.length === 0) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: 24,
        }}
      >
        <ChatCircleDots color={colors.textTertiary} size={28} />
        <Text
          style={{
            fontFamily: Fonts.ui,
            fontSize: 13,
            color: colors.textTertiary,
            marginTop: 10,
            textAlign: "center",
          }}
        >
          No discussion yet.
        </Text>
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 24 }}>
      {comments.map((c) => (
        <Pressable
          accessibilityRole="button"
          key={c.id}
          onPress={() => onOpenComment(c)}
          className="p-3 mb-2 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
        >
          <View className="self-end">
            <ReportButton person={c.author} targetType="annotation" targetId={c.id} />
          </View>
          <Text
            numberOfLines={2}
            style={{
              fontFamily: Fonts.body,
              fontSize: 14,
              color: colors.textPrimary,
              lineHeight: 21,
            }}
          >
            {c.containsSpoilers ? "Hidden for now, tap to read" : c.body}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function MembersList({ members, online }: { members: W.ReadPerson[]; online: Set<string> }) {
  const colors = useColors();
  if (members.length === 0) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textTertiary }}>
          No members yet.
        </Text>
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 24 }}>
      {members.map((m) => {
        const name = m.profile?.displayName ?? m.profile?.username ?? "Reader";
        const here = online.has(m.userId);
        return (
          <View
            key={m.userId}
            className="flex-row items-center p-3 mb-2 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
          >
            <Avatar profile={m.profile} size={36} style={{ marginRight: 12 }} />
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                fontFamily: Fonts.uiMedium,
                fontSize: 13,
                color: colors.textPrimary,
              }}
            >
              {name}
            </Text>
            {here ? (
              <Text style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.brandText }}>
                Here now
              </Text>
            ) : null}
          </View>
        );
      })}
    </ScrollView>
  );
}
