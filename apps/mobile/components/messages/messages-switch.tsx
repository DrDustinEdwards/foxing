import { webPage } from "@/lib/web-url";
import { MESSAGES_OFF_WORDS, useSetMessagesOn } from "@foxing/client/messages";
import { useState } from "react";
import { Linking, View } from "react-native";
import { Check, Heading, Line, Problem } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { useConfirmAdultHere } from "@/lib/store-age";
import { CARD } from "@/components/ui/card";

/** The switch. Turning messages on is also the reader's yes to the automated check, so the words beside it say what that is. */
export function MessagesSwitch({ on, adult }: { on: boolean; adult: boolean }) {
  const set = useSetMessagesOn();
  const adultStep = useConfirmAdultHere();
  const [said18, setSaid18] = useState(false);
  const pending = set.pending || adultStep.pending;

  // The store is asked for the age range again here, whatever the reader said before.
  async function turnOn() {
    if (await adultStep.run(adult)) await set.run({ on: true });
  }

  if (on)
    return (
      <View style={{ gap: 6 }}>
        <Line tone="dim">Messages are on.</Line>
        <Button
          quiet
          label="Turn them off"
          disabled={pending}
          onPress={() => set.fire({ on: false })}
        />
        <Problem error={set.error} />
      </View>
    );
  return (
    <View className={`${CARD} p-4`} style={{ gap: 10 }}>
      <Heading>Messages are off</Heading>
      {MESSAGES_OFF_WORDS.map((words) => (
        <Line key={words}>{words}</Line>
      ))}
      <Button quiet label="Privacy" onPress={() => void Linking.openURL(webPage("privacy"))} />
      {adult ? null : <Check label="I am 18 or older" on={said18} onChange={setSaid18} />}
      <Button
        label="Turn messages on"
        disabled={pending || (!adult && !said18)}
        onPress={() => void turnOn()}
      />
      <Problem error={adultStep.error ?? set.error} />
    </View>
  );
}
