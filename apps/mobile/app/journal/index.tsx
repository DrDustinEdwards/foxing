import { useJournal } from "@foxing/client";
import { useRouter } from "expo-router";
import { PickCard } from "@/components/book/pick-row";
import { Announcement } from "@/components/ui/announcement";
import { PickScreen } from "@/components/book/pick-screen";
import { Line } from "@/components/ui/form-parts";

export default function Journal() {
  const router = useRouter();
  const journal = useJournal();

  return (
    <PickScreen title="Journal" query={journal}>
      <Announcement placement="journal" />
      {journal.data?.length === 0 ? <Line size={14}>Nothing here yet.</Line> : null}
      {(journal.data ?? []).map((p) => (
        <PickCard
          key={p.slug}
          title={p.title}
          body={p.excerpt}
          meta={p.readingTimeMinutes ? `${p.readingTimeMinutes} min read` : "Read"}
          onPress={() => router.push(`/journal/${p.slug}`)}
        />
      ))}
    </PickScreen>
  );
}
