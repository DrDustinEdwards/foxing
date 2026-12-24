import { ApiError, failedRequestMessage } from "@foxing/client";
import { Text, View } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { Screen } from "@/components/ui/screen";

type Query = { error: unknown; refetch: () => unknown };

/** Why a page did not load, in the server's words or the connection's, with a retry. `notFound` is said for a page that is not there, which trying again cannot help. */
export function ErrorState({ query, notFound }: { query: Query; notFound?: string }) {
  const missing = notFound !== undefined && (!query.error || isNotFound(query.error));
  const colors = useColors();
  return (
    <View className="flex-1 items-center justify-center px-8 py-12">
      <Text
        style={{
          fontFamily: Fonts.ui,
          fontSize: 14,
          color: colors.textSecondary,
          textAlign: "center",
        }}
      >
        {missing ? notFound : failedRequestMessage(query.error)}
      </Text>
      {missing ? null : (
        <View style={{ marginTop: 16 }}>
          <Button label="Retry" onPress={() => void query.refetch()} />
        </View>
      )}
    </View>
  );
}

export function isNotFound(error: unknown) {
  return error instanceof ApiError && error.status === 404;
}

export function ErrorScreen(props: { query: Query; notFound: string }) {
  return (
    <Screen>
      <BackHeader title="" />
      <ErrorState {...props} />
    </Screen>
  );
}
