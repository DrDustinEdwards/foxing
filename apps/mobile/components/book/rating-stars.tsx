import { Star, StarHalf } from "phosphor-react-native";
import { Pressable, View } from "react-native";
import { useColors } from "@/constants/colors";

/** A rating in half-stars (1 to 10), shown as five stars. */
export function RatingStars({
  ratingHalf,
  size = 10,
  color,
}: {
  ratingHalf: number;
  size?: number;
  /** The rating color, unless the stars sit on artwork of their own. */
  color?: string;
}) {
  const colors = useColors();
  const fill = color ?? colors.textPrimary;
  return (
    <View
      className="flex-row"
      style={{ gap: 1 }}
      accessible
      accessibilityLabel={`Rated ${ratingHalf / 2} of 5`}
    >
      {[1, 2, 3, 4, 5].map((n) =>
        n * 2 - 1 === ratingHalf ? (
          <StarHalf key={n} color={fill} size={size} weight="fill" />
        ) : (
          <Star
            key={n}
            color={fill}
            size={size}
            weight={n * 2 <= ratingHalf ? "fill" : "regular"}
          />
        ),
      )}
    </View>
  );
}

/** Five stars to press, a half at a time; pressing the rating already given clears it. */
export function HalfStarRow({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const colors = useColors();
  // Each half is its own target, 24 by 48: half a star cannot be 44 wide and five stars still fit a phone.
  const SIZE = 48;
  return (
    <View
      className="flex-row"
      style={{ gap: 4 }}
      accessibilityRole="radiogroup"
      accessibilityLabel={`Rating, ${value} of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = value >= n;
        const half = !filled && value >= n - 0.5;
        const Icon = filled ? Star : half ? StarHalf : Star;
        const iconColor = filled || half ? colors.textPrimary : colors.textSecondary;
        const weight = filled || half ? "fill" : "regular";
        return (
          <View key={n} style={{ flexDirection: "row", position: "relative" }}>
            <Pressable
              onPress={() => onChange(value === n - 0.5 ? 0 : n - 0.5)}
              accessibilityRole="radio"
              accessibilityLabel={`${n - 0.5} stars`}
              accessibilityState={{ checked: value === n - 0.5 }}
              style={{ width: SIZE / 2, height: SIZE, zIndex: 1 }}
            />
            <Pressable
              onPress={() => onChange(value === n ? 0 : n)}
              accessibilityRole="radio"
              accessibilityLabel={`${n} ${n === 1 ? "star" : "stars"}`}
              accessibilityState={{ checked: value === n }}
              style={{ width: SIZE / 2, height: SIZE, zIndex: 1 }}
            />
            <View
              pointerEvents="none"
              style={{ position: "absolute", left: 0, top: 0, width: SIZE, height: SIZE }}
            >
              <Icon color={iconColor} weight={weight} size={SIZE} />
            </View>
          </View>
        );
      })}
    </View>
  );
}
