import { bookDate } from "@foxing/client/book-date";
import { count } from "@foxing/client/read-words";
import { useColors } from "@/constants/colors";
import { Radius } from "@/constants/shape";
import { Pressable, Text, View } from "react-native";
import { Fonts } from "@/constants/fonts";
import type * as W from "@foxing/types";
import { Check, Plus, User, UsersThree, CaretRight } from "phosphor-react-native";
import { Avatar } from "@/components/ui/avatar";
import { CoverBox } from "@/components/book/cover-box";

export function BookResult({
  hit,
  shelf,
  onPress,
  onAdd,
}: {
  hit: W.BookCard;
  /** The reader's shelf it is on already, so adding it again would move it. */
  shelf: string | undefined;
  onPress: () => void;
  /** Absent while the shelves are still loading. */
  onAdd?: () => void;
}) {
  const colors = useColors();
  const Mark = shelf ? Check : Plus;
  return (
    <View className="flex-row items-center p-2 mb-1" style={{ gap: 12 }}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${hit.title} by ${hit.author}`}
        onPress={onPress}
        className="flex-1 flex-row items-center"
      >
        <CoverBox
          uri={hit.coverUrl}
          width={40}
          height={60}
          radius={4}
          iconSize={16}
          style={{ marginRight: 12 }}
        />
        <View style={{ flex: 1 }}>
          <Text
            style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}
            numberOfLines={1}
          >
            {hit.title}
          </Text>
          <Text
            style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}
            numberOfLines={1}
          >
            {hit.author}
            {bookDate(hit) ? ` · ${bookDate(hit)}` : ""}
          </Text>
        </View>
      </Pressable>
      <Pressable
        onPress={onAdd}
        disabled={shelf !== undefined || !onAdd}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={
          shelf ? `${hit.title} is on ${shelf}` : `Add ${hit.title} to Want to read`
        }
        className="px-3 py-1 rounded-lg"
        style={{ backgroundColor: colors.bgSunken }}
      >
        <Mark color={colors.textPrimary} size={12} weight="bold" />
      </Pressable>
    </View>
  );
}

export function PersonResult({
  hit,
  onPress,
}: {
  hit: W.SearchSuggest["people"][number];
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      className="flex-row items-center p-2 mb-1 rounded-lg"
    >
      <Avatar profile={hit} size={36} style={{ marginRight: 12 }} />
      <View style={{ flex: 1 }}>
        <Text
          style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}
          numberOfLines={1}
        >
          {hit.displayName}
        </Text>
        <Text
          style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}
          numberOfLines={1}
        >
          @{hit.username}
        </Text>
      </View>
      <CaretRight color={colors.textSecondary} size={14} />
    </Pressable>
  );
}

export function ClubResult({
  hit,
  onPress,
}: {
  hit: W.SearchSuggest["clubs"][number];
  onPress: () => void;
}) {
  return (
    <IconResult
      Icon={UsersThree}
      title={hit.name}
      subtitle={hit.kind === "club" ? "Book club" : "Read"}
      onPress={onPress}
    />
  );
}

export function AuthorResult({
  hit,
  onPress,
}: {
  hit: W.SearchPage["authors"][number];
  onPress: () => void;
}) {
  return (
    <IconResult
      Icon={User}
      title={hit.name}
      subtitle={count(hit.bookCount, "book")}
      onPress={onPress}
    />
  );
}

function IconResult({
  Icon,
  title,
  subtitle,
  onPress,
}: {
  Icon: typeof User;
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      className="flex-row items-center p-2 mb-1 rounded-lg"
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: Radius,
          backgroundColor: colors.bgSunken,
          alignItems: "center",
          justifyContent: "center",
          marginRight: 12,
        }}
      >
        <Icon color={colors.textPrimary} size={18} />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}
          numberOfLines={1}
        >
          {title}
        </Text>
        <Text
          style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}
          numberOfLines={1}
        >
          {subtitle}
        </Text>
      </View>
    </Pressable>
  );
}
