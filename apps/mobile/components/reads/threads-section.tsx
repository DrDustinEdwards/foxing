import { useReadThreads } from "@foxing/client";
import type * as W from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { inputStyle, Line, ShowMore } from "@/components/ui/form-parts";
import { NewThreadSheet } from "@/components/reads/new-thread-sheet";
import { ThreadRow } from "@/components/reads/thread-row";
import { Button } from "@/components/ui/button";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { noThreadsLine } from "@/lib/forum-words";

/** A read's general threads, a book club's or a book's forum: start one, search them, and see which hold something new. */
export function ThreadsSection({
  readId,
  threads,
  nextCursor,
  canWrite,
  leads,
}: W.ReadThreadsPage & {
  readId: string;
  canWrite: boolean;
  /** The people leading may announce: a thread that tells every seat. */
  leads?: boolean;
}) {
  const colors = useColors();
  const router = useRouter();
  const [writing, setWriting] = useState(false);
  const [asked, setAsked] = useState("");
  // The page carries the first threads; a search, or a list longer than that, is read a page at a time.
  const paged = asked.length > 0 || nextCursor !== null;
  const found = useReadThreads(readId, asked, paged);
  const shown = found.data?.pages.flatMap((p) => p.threads) ?? (asked ? [] : threads);
  const openThread = (threadId: string) => {
    setWriting(false);
    router.push(`/reads/thread/${threadId}`);
  };

  return (
    <View style={{ marginTop: 24 }}>
      <View className="flex-row items-center justify-between" style={{ marginBottom: 10, gap: 12 }}>
        <Title size={32} style={{ flexShrink: 1 }}>
          Discussions
        </Title>
        {canWrite ? <Button label="New thread" quiet onPress={() => setWriting(true)} /> : null}
      </View>
      {threads.length > 0 || asked ? (
        <TextInput
          // The search runs when it is sent, not at each letter. An emptied box is the whole list again.
          onSubmitEditing={(e) => setAsked(e.nativeEvent.text.trim())}
          onChangeText={(text) => text.trim() || setAsked("")}
          maxLength={120}
          placeholder="Search the discussions"
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel="Search the discussions"
          returnKeyType="search"
          autoCorrect={false}
          style={{ ...inputStyle(colors), marginBottom: 10 }}
        />
      ) : null}
      {shown.length === 0 ? (
        <View accessibilityLiveRegion="polite">
          <Line>{noThreadsLine(asked ? found : null)}</Line>
        </View>
      ) : null}
      {shown.map((t) => (
        <ThreadRow key={t.id} thread={t} onOpen={() => openThread(t.id)} />
      ))}
      {paged ? <ShowMore list={found} /> : null}
      {writing ? (
        <NewThreadSheet
          readId={readId}
          leads={leads}
          onClose={() => setWriting(false)}
          onPosted={openThread}
        />
      ) : null}
    </View>
  );
}
