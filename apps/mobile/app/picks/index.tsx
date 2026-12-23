import { count } from "@foxing/client/read-words";
import { usePickClubs } from "@foxing/client";
import { useRouter } from "expo-router";
import { PickCard } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";

export default function Picks() {
  const router = useRouter();
  const clubs = usePickClubs();

  return (
    <PickScreen title="Book club picks" query={clubs}>
      {(clubs.data ?? []).map((c) => (
        <PickCard
          key={c.slug}
          title={c.name}
          body={c.description}
          meta={count(c.pickCount, "pick")}
          onPress={() => router.push(`/picks/${c.slug}`)}
        />
      ))}
    </PickScreen>
  );
}
