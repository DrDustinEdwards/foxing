import { useCompanion } from "@foxing/client";
import { useState } from "react";
import { View, Text, TextInput, ActivityIndicator } from "react-native";
import { CompanionStatus } from "@/components/reader/companion-status";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { inputStyle, Line } from "@/components/ui/form-parts";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** Mount it only while it is open: each opening is a new talk. */
export function CompanionChat({
  bookTitle,
  bookId,
  readId,
  seedQuestion,
  onClose,
}: {
  bookTitle: string;
  bookId: string;
  /** The read the reader is in. The server checks it against the book; it adds no one's notes to what is sent. */
  readId?: string;
  seedQuestion: string;
  onClose: () => void;
}) {
  const colors = useColors();
  const companion = useCompanion();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState(seedQuestion);
  // Kept here: a failed turn leaves the companion with none, and the talk goes on in the same thread.
  const [threadId, setThreadId] = useState<string>();
  if (companion.threadId && companion.threadId !== threadId) setThreadId(companion.threadId);
  const sending = companion.pending;

  // Asks the last question in `asked` and adds the reply; `send` and Try again both come here.
  async function ask(asked: ChatMessage[]) {
    const message = asked.at(-1)?.content;
    if (!message) return;
    const reply = await companion.run({
      action: "chat",
      bookId,
      readId,
      message,
      threadId,
    });
    if (reply) answered(reply);
  }
  const answered = (reply: string) =>
    setMessages((asked) => [...asked, { role: "assistant", content: reply }]);

  function send() {
    const message = input.trim();
    if (!message || sending) return;
    const updated = [...messages, { role: "user" as const, content: message }];
    setMessages(updated);
    setInput("");
    void ask(updated);
  }

  const shown: ChatMessage[] =
    sending && companion.text
      ? [...messages, { role: "assistant", content: companion.text }]
      : messages;

  return (
    <SheetScaffold
      visible
      onClose={onClose}
      followEnd
      stickyFooter
      contentContainerStyle={{ padding: 16, gap: 12 }}
      header={<SheetCloseBar onClose={onClose}>AI companion</SheetCloseBar>}
      footer={
        <View className="flex-row items-end" style={{ gap: 8 }}>
          <TextInput
            value={input}
            onChangeText={setInput}
            accessibilityLabel="Your question"
            placeholder="Ask something…"
            placeholderTextColor={colors.textSecondary}
            multiline
            maxLength={4000}
            style={[inputStyle(colors), { flex: 1, maxHeight: 140 }]}
          />
          <Button label="Send" disabled={sending || !input.trim()} onPress={send} />
        </View>
      }
    >
      {shown.length === 0 ? <Line tone="dim">Ask anything about {bookTitle}.</Line> : null}
      {shown.map((m, i) => {
        const mine = m.role === "user";
        return (
          <View
            key={i}
            className={
              mine
                ? "rounded-2xl px-4 py-3 self-end bg-brand-ui-light dark:bg-brand-ui-dark"
                : `${CARD} px-4 py-3 self-start`
            }
            style={{ maxWidth: "85%" }}
          >
            <Text
              selectable
              className={
                mine
                  ? "font-body text-text-on-brand-light dark:text-text-on-brand-dark"
                  : "font-body text-text-primary-light dark:text-text-primary-dark"
              }
            >
              {m.content}
            </Text>
          </View>
        );
      })}
      {sending && !companion.text ? <ActivityIndicator color={colors.brandUi} /> : null}
      <CompanionStatus
        companion={companion}
        onAnswer={answered}
        planLine="The companion is a Foxing Plus feature."
        onRetry={() => void ask(messages)}
      />
    </SheetScaffold>
  );
}
