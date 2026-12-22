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
import { Choice, Heading, Line, Problem, TextField } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";

/** A first message. `to` is the reader named by a "Message" button beside their name; without it the reader picks one. */
export function NewMessage({ to }: { to: string | null }) {
  const router = useRouter();
  const people = useMessagePeople(!to);
  const [picked, setPicked] = useState(to ?? "");
  const [body, setBody] = useState("");
  const asked = useMessageWith(picked, picked.length > 0);
  const start = useStartMessage();
  const bar = asked.data?.bar ?? null;
  const list = people.data?.people ?? [];
  // The two already talk: the message belongs in their conversation.
  const existing = asked.data?.conversationId;

  async function send() {
    const sent = await start.run({ toUserId: picked, body: body.trim() });
    if (!sent) return;
    setBody("");
    router.push(`/messages/${sent.conversationId}`);
  }

  return (
    <View
      className="p-4 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
      style={{ gap: 10 }}
    >
      <Heading>
        {to && asked.data ? `Message ${personName(asked.data.person)}` : "New message"}
      </Heading>
      {to ? null : list.length === 0 ? (
        <Line tone="dim">{people.isPending ? "Loading..." : NOBODY_TO_MESSAGE}</Line>
      ) : (
        <Choice
          label="To"
          value={picked}
          onChange={setPicked}
          options={list.map((p) => ({ value: p.id, label: personName(p) }))}
        />
      )}
      {to && asked.isError ? (
        <Line>That reader cannot be messaged.</Line>
      ) : bar ? (
        <Line>{BAR_WORDS[bar]}</Line>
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
