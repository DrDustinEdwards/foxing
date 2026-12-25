import { activityText } from "@foxing/client";
import type * as W from "@foxing/types";
import { Pressable, Text, View } from "react-native";
import {
  BookOpen,
  ChatCircle,
  CheckCircle,
  HighlighterCircle,
  ListBullets,
  Star,
  UserPlus,
  UsersThree,
} from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Avatar } from "@/components/ui/avatar";
import { relativeTime } from "@/lib/relative-time";
import { CARD } from "@/components/ui/card";
import { CoverBox } from "@/components/book/cover-box";

export function FeedRow({
  row,
  onOpenActor,
  onOpenBook,
}: {
  row: W.FeedRow;
  onOpenActor: (username: string) => void;
  onOpenBook: (slug: string) => void;
}) {
  const colors = useColors();
  if (row.kind === "follower") {
    return (
      <View className={`${CARD} flex-row items-center p-3`} style={{ gap: 10 }}>
        <UserPlus color={colors.brandText} size={16} />
        <Text style={{ flex: 1, fontFamily: Fonts.ui, fontSize: 14, color: colors.textPrimary }}>
          {row.actorLabel}
        </Text>
        <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}>
          {relativeTime(row.createdAt)}
        </Text>
      </View>
    );
  }
  const Icon = iconForType(row.type);
  const actor = row.actor;
  const name = actor?.displayName ?? actor?.username ?? "Someone";
  return (
    <View className={`${CARD} flex-row p-3`}>
      <Pressable
        onPress={() => actor && onOpenActor(actor.username)}
        disabled={!actor}
        accessible={!!actor}
        hitSlop={4}
        accessibilityRole="link"
        accessibilityLabel={name}
      >
        <Avatar profile={actor} size={40} />
      </Pressable>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <View className="flex-row items-center" style={{ marginBottom: 2 }}>
          {/* oxlint-disable-next-line react/static-components -- iconForType returns one of the module's icon components, never a new one */}
          <Icon color={colors.brandText} size={14} weight="regular" />
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 12,
              color: colors.textSecondary,
              marginLeft: 6,
            }}
          >
            {relativeTime(row.createdAt)}
          </Text>
        </View>
        <Text
          style={{
            fontFamily: Fonts.ui,
            fontSize: 14,
            color: colors.textPrimary,
            lineHeight: 20,
          }}
        >
          <Text
            onPress={() => actor && onOpenActor(actor.username)}
            style={{ fontFamily: Fonts.uiMedium }}
          >
            {name}
          </Text>{" "}
          {activityText(row)}
        </Text>
        {row.book ? (
          <Pressable
            onPress={() => row.book && onOpenBook(row.book.slug)}
            accessibilityRole="link"
            className="flex-row items-center mt-2"
            style={{ gap: 8 }}
          >
            <CoverBox uri={row.book.coverUrl} width={28} height={42} radius={3} iconSize={14} />
            <Text
              style={{ flex: 1, fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.brandText }}
              numberOfLines={1}
            >
              {row.book.title}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function iconForType(type: string) {
  switch (type) {
    case "finished_book":
      return CheckCircle;
    case "highlighted":
      return HighlighterCircle;
    case "reviewed":
      return ChatCircle;
    case "rated":
      return Star;
    case "joined_club":
      return UsersThree;
    case "list_created":
      return ListBullets;
    default:
      return BookOpen;
  }
}
