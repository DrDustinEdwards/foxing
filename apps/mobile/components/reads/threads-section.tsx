import { useReadThreads } from "@foxing/client";
import type * as W from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { Line, ShowMore } from "@/components/reads/lead-ui";
import { NewThreadSheet } from "@/components/reads/new-thread-sheet";
import { ThreadRow } from "@/components/reads/thread-row";
import { Button } from "@/components/ui/button";
import { inputStyle } from "@/components/ui/form-field";
import { SectionLabel } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { noThreadsLine } from "@/lib/forum-words";

/** The page that comes with a read's own; a list this long has more behind it. */
const FIRST = 50;

/** A read's general threads, a book club's or a book's forum: start one, search them, and see which hold something new. */
export function ThreadsSection({
  readId,
  threads,
  canWrite,
  leads,
}: {
  readId: string;
  threads: W.ReadThreadItem[];
  canWrite: boolean;
  /** The people leading may announce: a thread that tells every seat. */
  leads?: boolean;
}) {
  const colors = useColors();
  const router = useRouter();
  const [writing, setWriting] = useState(false);
  const [q, setQ] = useState("");
  const asked = q.trim();
  // The page carries the first threads; a search, or a list longer than that, is read a page at a time.
  const paged = asked.length > 0 || threads.length >= FIRST;
  const found = useReadThreads(readId, asked, paged);
  const shown = found.data?.pages.flatMap((p) => p.threads) ?? (asked ? [] : threads);
  const openThread = (threadId: string) => {
    setWriting(false);
    router.push(`/reads/thread/${threadId}` as never);
  };

  return (
    <View style={{ marginTop: 20 }}>
      <View className="flex-row items-center justify-between" style={{ marginBottom: 10 }}>
        <SectionLabel>Discussions</SectionLabel>
        {canWrite ? <Button label="New thread" quiet onPress={() => setWriting(true)} /> : null}
      </View>
      {threads.length > 0 || asked ? (
        <TextInput
          value={q}
          onChangeText={setQ}
          maxLength={120}
          placeholder="Search the discussions"
          placeholderTextColor={colors.textTertiary}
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
      <NewThreadSheet
        visible={writing}
        clubId={readId}
        leads={leads}
        onClose={() => setWriting(false)}
        onPosted={openThread}
      />
    </View>
  );
}
