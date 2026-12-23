import { STATE_WORDS, useAllConversations, useMessages } from "@foxing/client/messages";
import { personName } from "@foxing/client/read-words";
import type { ConversationItem } from "@foxing/types";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Pressable, View } from "react-native";
import { MessagesSwitch } from "@/components/messages/messages-switch";
import { NewMessage } from "@/components/messages/new-message";
import { Heading, Line } from "@/components/reads/lead-ui";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { ErrorScreen } from "@/components/ui/error-state";
import { PullScroll } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { relativeTime } from "@/lib/relative-time";

function Row({ c }: { c: ConversationItem }) {
  const router = useRouter();
  const name = personName(c.with);
  const news = c.unread > 0 ? ` · ${c.unread} new` : "";
  const state = STATE_WORDS[c.state] ? `${STATE_WORDS[c.state]} · ` : "";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${name}${news}. ${state}${relativeTime(c.lastMessageAt)}`}
      onPress={() => router.push(`/messages/${c.id}`)}
      className="p-3 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
      style={{ gap: 2 }}
    >
      <Line tone="strong" size={15}>
        {name}
        {news}
      </Line>
      <Line tone="dim">
        {state}
        {relativeTime(c.lastMessageAt)}
      </Line>
    </Pressable>
  );
}

/** The reader's conversations, the switch, and a first message. `to` names a reader, from the "Message" button on their profile. */
export default function MessagesScreen() {
  const colors = useColors();
  const { to } = useLocalSearchParams<{ to?: string }>();
  const query = useMessages();
  const page = query.data;
  const { conversations, more } = useAllConversations(page);

  if (query.isPending)
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  if (!page) return <ErrorScreen query={query} notFound="Messages not found." />;
  const requests = conversations.filter((c) => c.state === "request_in");
  const rest = conversations.filter((c) => c.state !== "request_in");

  return (
    <Screen>
      <BackHeader title="Messages" />
      <PullScroll refresh={[["messages"]]} inset={16} keyboard>
        <View style={{ gap: 18, paddingBottom: 32 }}>
          <MessagesSwitch on={page.on} adult={page.adult} />
          {page.on ? <NewMessage key={to ?? ""} to={to ?? null} /> : null}
          {requests.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Heading>Requests</Heading>
              {requests.map((c) => (
                <Row key={c.id} c={c} />
              ))}
            </View>
          ) : null}
          <View style={{ gap: 8 }}>
            <Heading>Conversations</Heading>
            {rest.length === 0 ? <Line tone="dim">No conversations yet.</Line> : null}
            {rest.map((c) => (
              <Row key={c.id} c={c} />
            ))}
            {more.hasNextPage ? (
              <Button
                quiet
                label={more.isFetchNextPageError ? "The rest did not load. Try again" : "Show more"}
                disabled={more.isFetchingNextPage}
                onPress={() => void more.fetchNextPage()}
              />
            ) : null}
          </View>
        </View>
      </PullScroll>
    </Screen>
  );
}
