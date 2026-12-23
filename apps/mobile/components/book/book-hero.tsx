import { View, Pressable, Image } from "react-native";
import { CaretLeft, type Icon, ShareNetwork } from "phosphor-react-native";
import type * as W from "@foxing/types";
import { CoverBox } from "@/components/book/cover-box";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";

function HeroButton({ Icon, label, onPress }: { Icon: Icon; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: colors.scrimLight,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon color={colors.textOnDark} size={18} />
    </Pressable>
  );
}

export function BookHero({
  book,
  onBack,
  onShare,
}: {
  book: W.BookPage["book"];
  onBack: () => void;
  onShare: () => void;
}) {
  const colors = useColors();
  return (
    <View style={{ height: 320, backgroundColor: colors.bgSunken }}>
      {/* The backdrop: the cover again, blurred, fading into the page in two steps. */}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute inset-0"
      >
        {book.coverUrl ? (
          <Image
            source={{ uri: book.coverUrl }}
            style={{ width: "100%", height: "100%" }}
            resizeMode="cover"
            blurRadius={4}
          />
        ) : null}
        {[
          { height: 120, opacity: 0.55 },
          { height: 60, opacity: 0.85 },
        ].map((fade) => (
          <View
            key={fade.height}
            className="absolute inset-x-0 bottom-0"
            style={{ backgroundColor: colors.bgBase, ...fade }}
          />
        ))}
      </View>
      <Screen bare edges={["top"]} className="absolute inset-x-0 top-0">
        <View className="flex-row items-center justify-between px-3 pt-1">
          <HeroButton Icon={CaretLeft} label="Back" onPress={onBack} />
          <HeroButton Icon={ShareNetwork} label="Share book" onPress={onShare} />
        </View>
      </Screen>
      <View className="absolute inset-x-0 items-center" style={{ bottom: -30 }}>
        <CoverBox
          uri={book.coverUrl}
          title={book.title}
          imageLabel={`${book.title} book cover`}
          width={120}
          height={180}
          radius={8}
          style={{ borderWidth: 1, borderColor: colors.borderSubtle }}
        />
      </View>
    </View>
  );
}
