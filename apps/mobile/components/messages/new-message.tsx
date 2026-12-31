import {
  BAR_WORDS,
  NOBODY_TO_MESSAGE,
  useMessagePeople,
  useMessageWith,
  useStartMessage,
} from "@foxing/client/messages";
import { personName } from "@foxing/client/read-words";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { ErrorState, isNotFound } from "@/components/ui/error-state";
import { Choice, Heading, Line, Problem, TextField } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";

/** A list longer than this gets a box to find a reader in. */
const SEARCH_FROM = 8;

/** A first message. `to` is the reader named by a "Message" button beside their name; without it the reader picks one. */
export function NewMessage({ to }: { to: string | null }) {
  const router = useRouter();
  const people = useMessagePeople(!to);
  const [picked, setPicked] = useState(to ?? "");
  const [body, setBody] = useState("");
  const [find, setFind] = useState("");
  const asked = useMessageWith(picked, picked.length > 0);
  const start = useStartMessage();
  const bar = asked.data?.bar ?? null;
  const list = people.data?.people ?? [];
  const chosen = list.find((p) => p.id === picked);
  // Two readers can share a display name, so each is named with their username too.
  const named = (p: (typeof list)[number]) => `${personName(p)} @${p.username}`;
  const matches = list.filter((p) => named(p).toLowerCase().includes(find.trim().toLowerCase()));
  // What was written for one reader does not follow the choice to another.
  const pick = (id: string) => {
    setPicked(id);
    setBody("");
  };
  // The two already talk: the message belongs in their conversation.
  const existing = asked.data?.conversationId;

  async function send() {
    const sent = await start.run({ toUserId: picked, body: body.trim() });
    if (!sent) return;
    // What was typed while this one was on its way stays.
    setBody((now) => (now === body ? "" : now));
    router.push(`/messages/${sent.conversationId}`);
  }

  return (
    <View className={`${CARD} p-4`} style={{ gap: 10 }}>
      <Heading>
        {to && asked.data ? `Message ${personName(asked.data.person)}` : "New message"}
      </Heading>
      {to ? null : people.isError ? (
        <ErrorState query={people} />
      ) : list.length === 0 ? (
        <Line tone="dim">{people.isPending ? "Loading…" : NOBODY_TO_MESSAGE}</Line>
      ) : chosen ? (
        // Once a reader is picked the list folds to their name, so the box to write in is next.
        <View className="flex-row items-center justify-between" style={{ gap: 8 }}>
          <Line tone="strong">To {named(chosen)}</Line>
          <Button quiet label="Change" onPress={() => pick("")} />
        </View>
      ) : (
        <>
          {list.length > SEARCH_FROM ? (
            <TextField label="Find a reader" value={find} onChangeText={setFind} />
          ) : null}
          {matches.length === 0 ? (
            <Line accessibilityLiveRegion="polite">No one matches that name.</Line>
          ) : (
            <Choice
              label="To"
              value={picked}
              onChange={pick}
              options={matches.map((p) => ({ value: p.id, label: named(p) }))}
            />
          )}
        </>
      )}
      {asked.isError && !isNotFound(asked.error) ? (
        <ErrorState query={asked} />
      ) : asked.isError || bar ? (
        <View accessibilityLiveRegion="polite">
          <Line>{bar ? BAR_WORDS[bar] : "That reader cannot be messaged."}</Line>
        </View>
      ) : picked && asked.data ? (
        <>
          <TextField
            tall={90}
            maxLength={2000}
            label={existing ? "Your message" : "Your first message is a request they can accept"}
            value={body}
            onChangeText={setBody}
          />
          <Button
            label={existing ? "Send" : "Send request"}
            disabled={start.pending || !body.trim()}
            onPress={() => void send()}
          />
        </>
      ) : null}
      <Problem error={start.error} />
    </View>
  );
}
