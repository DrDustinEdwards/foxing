import { useAward } from "@foxing/client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { PickRow } from "@/components/book/pick-row";
import { PickScreen } from "@/components/book/pick-screen";

export default function AwardDetail() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const award = useAward(slug);

  return (
    <PickScreen
      title={award.data?.name ?? "Award"}
      query={award}
      notFound="This award is not here."
    >
      {(award.data?.entries ?? []).map((e) => (
        <PickRow
          key={`${e.year}-${e.book.slug}`}
          book={e.book}
          date={[e.year, e.distinction].filter(Boolean).join(" · ")}
          onPress={() => router.push(`/book/${e.book.slug}`)}
        />
      ))}
    </PickScreen>
  );
}
