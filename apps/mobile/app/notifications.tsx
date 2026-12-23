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
      <BackHeader title="Notifications">
        {pages?.[0]?.unread ? (
          <Pressable onPress={() => markRead.fire()} hitSlop={8} accessibilityRole="button">
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.brandText }}>
              Mark all read
            </Text>
          </Pressable>
        ) : null}
      </BackHeader>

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
              icon={<Bell color={colors.brandSubtleText} size={28} />}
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
      className="flex-row items-start mb-2 p-3 rounded-2xl border"
      style={{
        borderColor: colors.borderSubtle,
        backgroundColor: n.isRead ? colors.bgSurface : colors.bgSelected,
        borderLeftWidth: n.isRead ? 1 : 3,
        borderLeftColor: n.isRead ? colors.borderSubtle : colors.brandUi,
      }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.brandSubtle,
          marginRight: 12,
        }}
      >
        <Kind color={colors.brandSubtleText} size={18} />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}
          numberOfLines={2}
        >
          {n.title}
        </Text>
        {n.body ? (
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 13,
              color: colors.textSecondary,
              marginTop: 2,
              lineHeight: 18,
            }}
            numberOfLines={2}
          >
            {n.body}
          </Text>
        ) : null}
        <Text
          style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textTertiary, marginTop: 4 }}
        >
          {when}
        </Text>
      </View>
    </Pressable>
  );
}
