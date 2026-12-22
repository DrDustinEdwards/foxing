import { usePickClubs } from "@foxing/client";
import { useRouter } from "expo-router";
import { PickCard } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";

export default function Picks() {
  const router = useRouter();
  const clubs = usePickClubs();

  return (
    <PickScreen title="Book club picks" loading={clubs.isPending}>
      {(clubs.data ?? []).map((c) => (
        <PickCard
          key={c.slug}
          title={c.name}
          body={c.description}
          meta={`${c.pickCount} ${c.pickCount === 1 ? "pick" : "picks"}`}
          onPress={() => router.push(`/picks/${c.slug}` as never)}
        />
      ))}
    </PickScreen>
  );
}
