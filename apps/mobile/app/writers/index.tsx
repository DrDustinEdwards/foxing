import { keys } from "@foxing/client";
import { useWritersIndex, WRITERS_WORDS } from "@foxing/client/writers";
import type { WriterRelease } from "@foxing/types";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Heading, Line } from "@/components/ui/form-parts";
import { releaseRow } from "@/lib/club-words";
import { ListCard } from "@/components/reads/list-card";
import { ReadFrame } from "@/components/reads/read-frame";
import { Button } from "@/components/ui/button";

function Releases({
  title,
  note,
  releases,
}: {
  title: string;
  note: string;
  releases: WriterRelease[];
}) {
  if (releases.length === 0) return null;
  return (
    <View style={{ marginBottom: 20 }}>
      <Heading>{title}</Heading>
      <Line tone="dim" style={{ marginTop: 4, marginBottom: 10 }}>
        {note}
      </Line>
      {releases.map((r) => (
        <ListCard key={r.book.id} row={releaseRow(r, r.description)} />
      ))}
    </View>
  );
}

/** New books by writers on Foxing, a chapter at a time, and the ones rising now. */
export default function Writers() {
  const router = useRouter();
  return (
    <ReadFrame
      query={useWritersIndex()}
      notFound={WRITERS_WORDS.none}
      title={() => "Writers"}
      refresh={[keys.writersIndex]}
      action={() => (
        <Button quiet label="Share your own" onPress={() => router.push("/writer-page")} />
      )}
    >
      {({ newest, rising }) => (
        <View style={{ paddingTop: 8 }}>
          {newest.length === 0 ? <Line size={14}>{WRITERS_WORDS.none}</Line> : null}
          <Releases title="Rising" note={WRITERS_WORDS.rising} releases={rising} />
          <Releases title="New" note={WRITERS_WORDS.newest} releases={newest} />
        </View>
      )}
    </ReadFrame>
  );
}
