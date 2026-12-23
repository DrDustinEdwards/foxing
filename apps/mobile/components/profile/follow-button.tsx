import { useFollow } from "@foxing/client";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Plus, Check } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Problem } from "@/components/ui/form-parts";

export function FollowButton({
  userId,
  name,
  isFollowing: known,
  size = "md",
}: {
  userId: string;
  /** Whose it is, for a screen reader in a list. */
  name: string;
  isFollowing: boolean;
  size?: "sm" | "md";
}) {
  const colors = useColors();
  const follow = useFollow();
  // The choice shows until the page it was made on has it too; one that was refused goes back.
  const [chosen, setChosen] = useState<boolean | null>(null);
  if (chosen !== null && chosen === known) setChosen(null);
  const isFollowing = chosen ?? known;
  const toggle = () => {
    setChosen(!isFollowing);
    void follow
      .run({ userId, on: !isFollowing })
      .then((done) => done === undefined && setChosen(null));
  };
  const labelSize = size === "sm" ? 12 : 13;
  const padX = size === "sm" ? 12 : 16;
  const padY = size === "sm" ? 6 : 8;
  const iconSize = size === "sm" ? 12 : 14;
  const fg = isFollowing ? colors.textPrimary : colors.textOnBrand;

  return (
    <View style={{ alignItems: "flex-end", gap: 4, maxWidth: 180 }}>
      <Pressable
        onPress={toggle}
        disabled={follow.pending}
        accessibilityRole="button"
        accessibilityLabel={`${isFollowing ? "Unfollow" : "Follow"} ${name}`}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: padX,
          paddingVertical: padY,
          borderRadius: 999,
          backgroundColor: isFollowing ? colors.bgSurface : colors.brandUi,
          borderColor: isFollowing ? colors.borderInteractive : colors.brandUi,
          borderWidth: 1,
          opacity: follow.pending ? 0.7 : 1,
        }}
      >
        {isFollowing ? (
          <Check color={fg} size={iconSize} weight="bold" />
        ) : (
          <Plus color={fg} size={iconSize} weight="bold" />
        )}
        <Text style={{ fontFamily: Fonts.uiMedium, fontSize: labelSize, color: fg }}>
          {isFollowing ? "Following" : "Follow"}
        </Text>
      </Pressable>
      <Problem error={follow.error} />
    </View>
  );
}
