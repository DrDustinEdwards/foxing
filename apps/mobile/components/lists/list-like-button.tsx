import { useReaction } from "@foxing/client";
import { Pressable, Text, View } from "react-native";
import { Heart } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Problem } from "@/components/ui/form-parts";

interface Props {
  listId: string;
  liked: boolean;
  count: number;
}

export function ListLikeButton({ listId, liked, count }: Props) {
  const colors = useColors();
  const reaction = useReaction();
  const color = liked ? colors.brandUi : colors.textSecondary;
  return (
    <View style={{ alignItems: "flex-end" }}>
      <Pressable
        onPress={() => reaction.fire({ targetType: "reader_list", targetId: listId, on: !liked })}
        disabled={reaction.pending}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityState={{ selected: liked }}
        accessibilityLabel={`${liked ? "Unlike this list" : "Like this list"}, ${count} ${count === 1 ? "like" : "likes"}`}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingHorizontal: 6,
          paddingVertical: 4,
        }}
      >
        <Heart color={color} size={16} weight={liked ? "fill" : "regular"} />
        {count > 0 ? (
          <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color }}>{count}</Text>
        ) : null}
      </Pressable>
      <Problem error={reaction.error} />
    </View>
  );
}
