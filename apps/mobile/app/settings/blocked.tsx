import { useBlock, useBlocks } from "@foxing/client";
import { Prohibit } from "phosphor-react-native";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { PersonRow } from "@/components/profile/person-row";
import { BackHeader } from "@/components/ui/back-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { SheetError } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export default function BlockedPeopleScreen() {
  const colors = useColors();
  const blocks = useBlocks();
  const block = useBlock();
  const blocked = blocks.data ?? [];

  return (
    <Screen>
      <BackHeader title="Blocked people" />
      {blocks.isPending ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.brandUi} />
        </View>
      ) : !blocks.data ? (
        <ErrorState onRetry={() => void blocks.refetch()} />
      ) : blocked.length === 0 ? (
        <EmptyState
          icon={<Prohibit color={colors.brandUi} size={28} />}
          title="No one is blocked"
          body="When you block someone, you will not see what they write. You can unblock them here."
        />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
          {blocked.map((p) => (
            <PersonRow
              key={p.id}
              person={p}
              action={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Unblock ${p.displayName ?? p.username}`}
                  onPress={() => block.fire({ userId: p.id, on: false })}
                  disabled={block.pending}
                  className="px-4 py-2 rounded-full border"
                  style={{
                    borderColor: colors.borderInteractive,
                    opacity: block.pending ? 0.7 : 1,
                  }}
                >
                  <Text
                    style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}
                  >
                    Unblock
                  </Text>
                </Pressable>
              }
            />
          ))}
          {block.error ? <SheetError message={block.error} /> : null}
        </ScrollView>
      )}
    </Screen>
  );
}
