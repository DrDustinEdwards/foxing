import {
  BAR_WORDS,
  messagesInOrder,
  useAnswerRequest,
  useConversation,
  useEarlierMessages,
  useRemoveMessage,
  useSendMessage,
} from "@foxing/client/messages";
import { personName } from "@foxing/client/read-words";
import type { ConversationPage, MessageItem } from "@foxing/types";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, ScrollView, type ScrollViewInstance, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { Line, Problem, TextField, whenText } from "@/components/reads/lead-ui";
import { ReportButton } from "@/components/safety/report-button";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { ErrorScreen, isNotFound } from "@/components/ui/error-state";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";

function Message({ m, page }: { m: MessageItem; page: ConversationPage }) {
  const remove = useRemoveMessage();
  const them = page.conversation.with;
  return (
    <View
      className="p-3 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
      style={{ gap: 4, width: "88%", alignSelf: m.mine ? "flex-end" : "flex-start" }}
    >
      <Line tone="strong" size={15}>
        {m.body}
      </Line>
      {m.held ? (
        <Line tone="dim">
          Only you can see this for now. A person looks at it before anyone else does.
        </Line>
      ) : null}
      <View className="flex-row items-center justify-between">
        <Line tone="dim" size={12}>
          {m.mine ? "You" : personName(them)} · {whenText(m.createdAt)}
        </Line>
        {m.mine ? (
          <Button
            quiet
            label="Delete"
            accessibilityLabel={`Delete your message from ${whenText(m.createdAt)}`}
            disabled={remove.pending}
            onPress={() => remove.fire({ messageId: m.id })}
          />
        ) : (
          <ReportButton person={them} targetType="message" targetId={m.id} />
        )}
      </View>
      <Problem error={remove.error} />
    </View>
  );
}

function Conversation({ page }: { page: ConversationPage }) {
  const router = useRouter();
  const { conversation, bar } = page;
  const earlier = useEarlierMessages(conversation.id, page.nextCursor);
  const send = useSendMessage();
  const answer = useAnswerRequest();
  const [body, setBody] = useState("");
  const them = conversation.with;
  const asked = conversation.state === "request_in";
  const more = earlier.data ? earlier.hasNextPage : page.nextCursor !== null;
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/messages"));
  const scrollRef = useRef<ScrollViewInstance>(null);
  // A conversation opens at its newest message; after that the page stays where the reader put it, but for their own send.
  const opened = useRef(false);
  const toEnd = (animated: boolean) => scrollRef.current?.scrollToEnd({ animated });

  return (
    <Screen>
      <BackHeader title={personName(them)}>
        {/* Blocking ends the conversation for both, so the screen has nothing left to show. */}
        <ReportButton
          person={them}
          targetType="profile"
          targetId={them?.id ?? ""}
          onBlocked={leave}
        />
      </BackHeader>
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 10, paddingHorizontal: 16, paddingBottom: 16 }}
        onContentSizeChange={() => {
          if (opened.current) return;
          opened.current = true;
          toEnd(false);
        }}
      >
        {more ? (
          <Button
            quiet
            label="Earlier messages"
            disabled={earlier.isFetching}
            onPress={() => void (earlier.data ? earlier.fetchNextPage() : earlier.refetch())}
          />
        ) : null}
        {messagesInOrder(page, earlier.data?.pages).map((m) => (
          <Message key={m.id} m={m} page={page} />
        ))}

        {asked ? (
          <View style={{ gap: 8 }}>
            <Line>
              {personName(them)} would like to message you. They are not told if you decline.
            </Line>
            <View className="flex-row" style={{ gap: 8 }}>
              <Button
                label="Accept"
                disabled={answer.pending}
                onPress={() => answer.fire({ conversationId: conversation.id, accept: true })}
              />
              <Button
                quiet
                label="Decline"
                disabled={answer.pending}
                onPress={() =>
                  void answer
                    .run({ conversationId: conversation.id, accept: false })
                    .then((ok) => ok && leave())
                }
              />
            </View>
            <Problem error={answer.error} />
          </View>
        ) : null}
      </ScrollView>
      <KeyboardStickyView>
        <View style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
          {bar ? (
            <View style={{ gap: 6 }} accessibilityLiveRegion="polite">
              <Line>{BAR_WORDS[bar]}</Line>
              {bar === "off" || bar === "adult" ? (
                <Button quiet label="Messages" onPress={() => router.replace("/messages")} />
              ) : null}
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              <TextField
                tall={70}
                maxLength={2000}
                label={asked ? "Or answer, which accepts" : "Write a message"}
                value={body}
                onChangeText={setBody}
              />
              <Problem error={send.error} />
              <Button
                label="Send"
                disabled={send.pending || !body.trim()}
                onPress={() =>
                  void send
                    .run({ conversationId: conversation.id, body: body.trim() })
                    .then((sent) => {
                      if (!sent) return;
                      setBody("");
                      setTimeout(() => toEnd(true), 300);
                    })
                }
              />
            </View>
          )}
        </View>
      </KeyboardStickyView>
    </Screen>
  );
}

/** One conversation. Opening it marks it read; it asks again every quarter minute while it is up. */
export default function ConversationScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  // Asking marks the conversation read, so it is asked only while this screen is the one in front.
  const query = useConversation(id, undefined, useIsFocused());

  if (query.isPending)
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  // A block either way ends the conversation for both, whatever copy is still held.
  if (!query.data || isNotFound(query.error))
    return <ErrorScreen query={query} notFound="Conversation not found." />;
  return <Conversation page={query.data} />;
}
