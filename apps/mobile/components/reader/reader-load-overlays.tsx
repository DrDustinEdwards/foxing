import { Screen } from "@/components/ui/screen";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { ErrorState, isNotFound } from "@/components/ui/error-state";
import { useRouter } from "expo-router";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { CaretLeft, X as XIcon } from "phosphor-react-native";
import { useColors } from "@/constants/colors";

export function ReaderLoadOverlays({
  readerState,
  readerError,
  themeColors,
  onBack,
}: {
  readerState: "loading" | "ready" | "error";
  readerError: string | null;
  themeColors: { background: string; text: string };
  onBack: () => void;
}) {
  const colors = useColors();
  return (
    <>
      {readerState === "loading" ? (
        <View
          pointerEvents="none"
          className="absolute inset-0 items-center justify-center"
          style={{ backgroundColor: themeColors.background }}
        >
          <ActivityIndicator color={colors.brandUi} />
          <Text className="font-ui mt-3 text-sm" style={{ color: themeColors.text, opacity: 0.7 }}>
            Loading book…
          </Text>
        </View>
      ) : null}

      {readerState === "error" ? (
        <View
          className="absolute inset-0 items-center justify-center px-6"
          style={{ backgroundColor: themeColors.background }}
        >
          <View className="flex-row items-center gap-2 mb-3">
            <XIcon color={colors.error} size={20} />
            <Text
              className="font-ui-medium text-lg text-center"
              style={{ color: themeColors.text }}
            >
              We couldn't open this book.
            </Text>
          </View>
          <Text
            className="font-ui text-sm mb-6 text-center"
            style={{ color: themeColors.text, opacity: 0.7 }}
          >
            {readerError}
          </Text>
          <Pressable accessibilityRole="button" onPress={onBack} className="flex-row items-center">
            <CaretLeft color={colors.brandUi} size={18} />
            <Text className="font-ui text-base ml-1" style={{ color: colors.brandUi }}>
              Back to library
            </Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

export function ReaderPending() {
  const colors = useColors();
  return (
    <Screen className="items-center justify-center">
      <ActivityIndicator color={colors.brandUi} />
    </Screen>
  );
}

/** The book did not load, or has no text to open here. */
export function ReaderMissingBook({
  id,
  query,
}: {
  id: string;
  query: { error: unknown; refetch: () => unknown };
}) {
  const router = useRouter();
  return (
    <Screen>
      <BackHeader />
      <ErrorState query={query} notFound="This book can't be read in the app." />
      {isNotFound(query.error) ? (
        <View className="items-center pb-6">
          <Button label="See the book's page" onPress={() => router.replace(`/book/${id}`)} />
        </View>
      ) : null}
    </Screen>
  );
}
