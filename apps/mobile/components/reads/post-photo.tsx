import { useEffect, useState } from "react";
import { Image, View } from "react-native";
import { sessionHeaders } from "@/lib/api";
import { webPage } from "@/lib/web-url";
import { Line } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";

/** A post's picture. It is behind the read's gate, so it is asked for with the reader's sign-in. */
export function PostPhoto({ postId, by }: { postId: string; by: string }) {
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  const [shape, setShape] = useState(4 / 3);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) return;
    let gone = false;
    void sessionHeaders().then(
      (signIn) => gone || setHeaders(signIn),
      () => gone || setFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [failed]);
  if (failed)
    return (
      <View className="flex-row flex-wrap items-center" style={{ gap: 10, marginTop: 8 }}>
        <Line>The picture did not load.</Line>
        <Button quiet label="Try again" onPress={() => setFailed(false)} />
      </View>
    );
  if (!headers) return null;
  return (
    <Image
      source={{ uri: webPage(`api/v1/posts/${postId}/photo`), headers }}
      accessibilityLabel={`Picture posted by ${by}`}
      onLoad={({ nativeEvent: { source } }) => setShape(source.width / source.height)}
      onError={() => setFailed(true)}
      resizeMode="contain"
      className="mt-2 w-full rounded-xl"
      style={{ aspectRatio: shape, maxHeight: 420 }}
    />
  );
}
