import { useEffect, useState } from "react";
import { Image } from "react-native";
import { API_URL, sessionHeaders } from "@/lib/api";

/** A post's picture. It is behind the read's gate, so it is asked for with the reader's sign-in. */
export function PostPhoto({ postId, by }: { postId: string; by: string }) {
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  const [shape, setShape] = useState(4 / 3);
  useEffect(() => {
    let gone = false;
    void sessionHeaders().then((signIn) => {
      if (!gone) setHeaders(signIn);
    });
    return () => {
      gone = true;
    };
  }, []);
  if (!headers) return null;
  return (
    <Image
      source={{ uri: `${API_URL}/api/v1/posts/${postId}/photo`, headers }}
      accessibilityLabel={`Picture posted by ${by}`}
      onLoad={({ nativeEvent: { source } }) => setShape(source.width / source.height)}
      resizeMode="contain"
      className="mt-2 w-full rounded-xl"
      style={{ aspectRatio: shape, maxHeight: 420 }}
    />
  );
}
