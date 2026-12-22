import { useJournal } from "@foxing/client";
import { Linking } from "react-native";
import { PickCard } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";

export default function Journal() {
  const journal = useJournal();

  return (
    <PickScreen title="Journal" loading={journal.isPending}>
      {(journal.data ?? []).map((p) => (
        <PickCard
          key={p.slug}
          title={p.title}
          body={p.excerpt}
          meta={p.readingTimeMinutes ? `${p.readingTimeMinutes} min read` : "Read on foxing.app"}
          onPress={() => void Linking.openURL(`https://foxing.app/journal/${p.slug}`)}
        />
      ))}
    </PickScreen>
  );
}
