import { View } from "react-native";
import { Title } from "@/components/ui/title";
import { Wordmark } from "@/components/ui/wordmark";

/** The share of the wordmark's box under the foot of its letters, where the g hangs. */
const BELOW = 47 / 242;

/**
 * "Just finish the Foxing book." with the wordmark as its Foxing, as tall as the type and standing on the same line.
 * `white` is the one for the fox field. A screen reader hears the sentence once.
 */
export function Slogan({ size, white }: { size: number; white?: boolean }) {
  const color = white ? "#FFFFFF" : undefined;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="Just finish the Foxing book.">
      <Title size={size} color={color} accessible={false}>
        Just finish the
      </Title>
      <View className="flex-row" style={{ alignItems: "baseline", columnGap: size * 0.22 }}>
        <View style={{ transform: [{ translateY: size * BELOW }] }}>
          <Wordmark height={size} tone={white ? "white" : "ground"} />
        </View>
        <Title size={size} color={color} accessible={false}>
          book.
        </Title>
      </View>
    </View>
  );
}
