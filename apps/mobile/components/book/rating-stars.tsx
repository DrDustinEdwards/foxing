import { Star, StarHalf } from "phosphor-react-native";
import { View } from "react-native";
import { useColors } from "@/constants/colors";

/** A rating in half-stars (1 to 10), shown as five stars. */
export function RatingStars({ ratingHalf, size = 10 }: { ratingHalf: number; size?: number }) {
  const colors = useColors();
  return (
    <View
      className="flex-row"
      style={{ gap: 1 }}
      accessible
      accessibilityLabel={`Rated ${ratingHalf / 2} of 5`}
    >
      {[1, 2, 3, 4, 5].map((n) =>
        n * 2 - 1 === ratingHalf ? (
          <StarHalf key={n} color={colors.brandSecondary} size={size} weight="fill" />
        ) : (
          <Star
            key={n}
            color={colors.brandSecondary}
            size={size}
            weight={n * 2 <= ratingHalf ? "fill" : "regular"}
          />
        ),
      )}
    </View>
  );
}
