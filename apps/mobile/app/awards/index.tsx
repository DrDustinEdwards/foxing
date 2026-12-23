import { count } from "@foxing/client/read-words";
import { useAwards } from "@foxing/client";
import { useRouter } from "expo-router";
import { PickCard } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";

export default function Awards() {
  const router = useRouter();
  const awards = useAwards();

  return (
    <PickScreen title="Awards" query={awards}>
      {(awards.data ?? []).map((a) => (
        <PickCard
          key={a.slug}
          title={a.name}
          body={a.scope}
          meta={count(a.count, "book")}
          onPress={() => router.push(`/awards/${a.slug}`)}
        />
      ))}
    </PickScreen>
  );
}
