import { keys, useMarkNotificationsRead, useNotificationPages } from "@foxing/client";
import type * as W from "@foxing/types";
import { useRouter } from "expo-router";
import {
  Bell,
  BookOpen,
  CalendarBlank,
  ChartBar,
  ChatCircleDots,
  EnvelopeSimple,
  Flag,
  Gift,
  Heart,
  type Icon,
  Megaphone,
  Money,
  Trophy,
  UserPlus,
  UsersThree,
} from "phosphor-react-native";
import { ActivityIndicator, Pressable, SectionList, Text, View } from "react-native";
import { BackHeader } from "@/components/ui/back-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Problem, ShowMore } from "@/components/ui/form-parts";
import { usePull } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { SectionLabel } from "@/components/ui/section-label";
import { SegmentTabs } from "@/components/ui/segment-tabs";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { notificationRoute } from "@/lib/notification-route";
import { relativeTime } from "@/lib/relative-time";

/** What each kind (core's notificationTypeValues) is about; a kind with none of these is a bell. */
const ICONS: Record<string, Icon> = {
  new_follower: UserPlus,
  club_request: UsersThree,
  club_approval: UsersThree,
  club_ownership: UsersThree,
  seat_confirmed: UsersThree,
  seat_approved: UsersThree,
  seat_invited: UsersThree,
  thread_reply: ChatCircleDots,
  post_reply: ChatCircleDots,
  mention: ChatCircleDots,
  message_request: EnvelopeSimple,
  message: EnvelopeSimple,
  poll: ChartBar,
  meeting_reminder: CalendarBlank,
  read_changed: CalendarBlank,
  read_cancelled: CalendarBlank,
  announcement: Megaphone,
  leader_note: Megaphone,
  reaction: Heart,
  badge_earned: Trophy,
  goal_met: Trophy,
  chapter_open: BookOpen,
  chapter_not_ready: BookOpen,
  read_starting: BookOpen,
  payment_problem: Money,
  payout_problem: Money,
  money_back: Money,
  money_received: Money,
  gift_claimed: Gift,
  report_received: Flag,
  report_urgent: Flag,
};

/** Today and the week before it are the reader's own days, from midnight. */
function sections(rows: W.NotificationItem[]) {
  const today = new Date().setHours(0, 0, 0, 0);
  const week = new Date(today);
  week.setDate(week.getDate() - 6);
  return [
    { title: "Today", data: rows.filter((n) => n.createdAt >= today) },
    {
      title: "This week",
      data: rows.filter((n) => n.createdAt < today && n.createdAt >= week.getTime()),
    },
    { title: "Earlier", data: rows.filter((n) => n.createdAt < week.getTime()) },
  ].filter((s) => s.data.length > 0);
}

export default function NotificationsScreen() {
  const colors = useColors();
  const router = useRouter();
  const query = useNotificationPages();
  const markRead = useMarkNotificationsRead();
  const pull = usePull([keys.notifications]);
  const pages = query.data?.pages;

  const open = (n: W.NotificationItem) => {
    if (!n.isRead) markRead.fire({ ids: [n.id] });
    const route = notificationRoute(n);
    if (route) router.push(route);
  };

  return (
    <Screen>
      <BackHeader>
        <View style={{ flex: 1 }} />
        {pages?.[0]?.unread ? (
          <Pressable onPress={() => markRead.fire()} hitSlop={8} accessibilityRole="button">
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}>
              Mark all read
            </Text>
          </Pressable>
        ) : null}
      </BackHeader>
      <View className="px-4 pb-3" style={{ gap: 12 }}>
        <Title size={56}>For you.</Title>
        <SegmentTabs
          tabs={[
            { key: "notifications", label: "Notifications" },
            { key: "messages", label: "Messages" },
          ]}
          active="notifications"
          onChange={(key) => key === "messages" && router.replace("/messages")}
        />
      </View>

      {query.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : !pages ? (
        <ErrorState query={query} />
      ) : (
        <SectionList
          sections={sections(pages.flatMap((p) => p.notifications))}
          keyExtractor={(n) => n.id}
          renderItem={({ item }) => <Row n={item} onPress={() => open(item)} />}
          renderSectionHeader={({ section }) => (
            <SectionLabel style={{ marginTop: 16, marginBottom: 6 }}>{section.title}</SectionLabel>
          )}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 12, paddingBottom: 32 }}
          ListHeaderComponent={<Problem error={markRead.error} />}
          ListEmptyComponent={
            <EmptyState
              icon={<Bell color={colors.textPrimary} size={28} />}
              title="You're all caught up."
            />
          }
          ListFooterComponent={<ShowMore list={query} />}
          onEndReached={() => {
            if (query.hasNextPage && !query.isFetching) void query.fetchNextPage();
          }}
          refreshControl={pull}
        />
      )}
    </Screen>
  );
}

function Row({ n, onPress }: { n: W.NotificationItem; onPress: () => void }) {
  const colors = useColors();
  const Kind = ICONS[n.type] ?? Bell;
  const when = relativeTime(n.createdAt);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[n.isRead ? null : "Unread", n.title, n.body, when]
        .filter(Boolean)
        .join(". ")}
      onPress={onPress}
      className="flex-row items-start mb-2 p-4 rounded-lg"
      style={{ backgroundColor: colors.bgSurface, gap: 12 }}
    >
      <View
        className="items-center justify-center"
        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.fill }}
      >
        <Kind color={colors.textPrimary} size={22} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View className="flex-row items-start" style={{ gap: 8 }}>
          <Text
            style={{ flex: 1, fontFamily: Fonts.strong, fontSize: 17, color: colors.textPrimary }}
            numberOfLines={2}
          >
            {n.title}
          </Text>
          <Text
            style={{
              fontFamily: n.isRead ? Fonts.ui : Fonts.strong,
              fontSize: 14,
              color: n.isRead ? colors.textSecondary : colors.brandText,
            }}
          >
            {when}
          </Text>
        </View>
        {n.body ? (
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 16,
              lineHeight: 22,
              color: n.isRead ? colors.textSecondary : colors.textPrimary,
            }}
            numberOfLines={3}
          >
            {n.body}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
