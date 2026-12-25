import { Screen } from "@/components/ui/screen";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { ErrorState, isNotFound } from "@/components/ui/error-state";
import { useRouter } from "expo-router";
import { View, Text, ActivityIndicator } from "react-native";
import { X as XIcon } from "phosphor-react-native";
import { Line } from "@/components/ui/form-parts";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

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
      {/* On the page's own ground, so the book does not flash in: its words are the page's own color too. */}
      {readerState === "loading" ? (
        <View
          pointerEvents="none"
          className="absolute inset-0 items-center justify-center"
          style={{ backgroundColor: themeColors.background }}
        >
          <ActivityIndicator color={themeColors.text} />
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 14,
              marginTop: 12,
              color: themeColors.text,
              opacity: 0.7,
            }}
          >
            Loading book…
          </Text>
        </View>
      ) : null}

      {/* No book to show, so on the app's own ground like the bars, where the app's colors are made to be read. */}
      {readerState === "error" ? (
        <View
          className="absolute inset-0 items-center justify-center px-6 bg-bg-base-light dark:bg-bg-base-dark"
          style={{ gap: 12 }}
        >
          <XIcon color={colors.error} size={20} />
          <Line tone="strong" size={18} style={{ textAlign: "center" }}>
            We couldn't open this book.
          </Line>
          <Line size={14} style={{ textAlign: "center", marginBottom: 12 }}>
            {readerError}
          </Line>
          <Button quiet label="Back to library" onPress={onBack} />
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
