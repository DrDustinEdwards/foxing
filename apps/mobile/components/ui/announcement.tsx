import { useAnnouncements } from "@foxing/client";
import type * as W from "@foxing/types";
import { Linking, View } from "react-native";
import { CARD } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Line } from "@/components/ui/form-parts";

/** Foxing's notice for one place, when there is one. The website's banner is on every page; the app's is on Today. */
export function Announcement({ placement }: { placement: W.Announcement["placement"] }) {
  const shown = useAnnouncements().data?.find((a) => a.placement === placement);
  if (!shown) return null;
  const { title, body, linkUrl, linkLabel } = shown;
  return (
    <View className={`${CARD} mb-4 p-4`} style={{ gap: 6 }}>
      <Line tone="strong">{title}</Line>
      <Line size={14}>{body}</Line>
      {linkUrl ? (
        <Button
          label={linkLabel ?? "Read more"}
          quiet
          onPress={() => void Linking.openURL(linkUrl)}
        />
      ) : null}
    </View>
  );
}
