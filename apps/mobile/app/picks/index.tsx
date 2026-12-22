import { usePickClubs } from "@foxing/client";
import { useRouter } from "expo-router";
import { Pressable, Text } from "react-native";
import { PickScreen } from "@/components/book/pick-screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export default function Picks() {
  const colors = useColors();
  const router = useRouter();
  const clubs = usePickClubs();

  return (
    <PickScreen title="Book club picks" loading={clubs.isPending}>
      {(clubs.data ?? []).map((c) => (
        <Pressable
          key={c.slug}
          accessibilityRole="button"
          onPress={() => router.push(`/picks/${c.slug}` as never)}
          className="p-4 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
        >
          <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}>
            {c.name}
          </Text>
          {c.description ? (
            <Text
              numberOfLines={2}
              style={{
                fontFamily: Fonts.body,
                fontSize: 13,
                color: colors.textSecondary,
                marginTop: 4,
              }}
            >
              {c.description}
            </Text>
          ) : null}
          <Text
            style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary, marginTop: 6 }}
          >
            {c.pickCount} {c.pickCount === 1 ? "pick" : "picks"}
          </Text>
        </Pressable>
      ))}
    </PickScreen>
  );
}
