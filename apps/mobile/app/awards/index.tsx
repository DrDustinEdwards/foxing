import { useAwards } from "@foxing/client";
import { useRouter } from "expo-router";
import { PickCard } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";

export default function Awards() {
  const router = useRouter();
  const awards = useAwards();

  return (
    <PickScreen title="Awards" loading={awards.isPending}>
      {(awards.data ?? []).map((a) => (
        <PickCard
          key={a.slug}
          title={a.name}
          body={a.scope}
          meta={`${a.count} ${a.count === 1 ? "book" : "books"}`}
          onPress={() => router.push(`/awards/${a.slug}` as never)}
        />
      ))}
    </PickScreen>
  );
}
