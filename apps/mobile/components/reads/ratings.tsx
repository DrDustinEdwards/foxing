// The ratings a read's people chose to share: your own first, then everyone's once you have finished the book or ask to see.
import { useRatings, useShareRating } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { starsWords } from "@foxing/client/talk-words";
import { useState } from "react";
import { View } from "react-native";
import { HalfStarRow } from "@/components/book/rating-stars";
import { Check, Line, Problem } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";

function MyRating({
  readId,
  mine,
  shared,
}: {
  readId: string;
  mine: number | null;
  shared: boolean;
}) {
  const save = useShareRating();
  const [stars, setStars] = useState((mine ?? 0) / 2);
  const [share, setShare] = useState(shared || mine === null);
  const ratingHalf = Math.round(stars * 2);
  return (
    <View style={{ gap: 8 }}>
      <HalfStarRow value={stars} onChange={setStars} />
      <Check label="Share it with everyone here" on={share} onChange={setShare} />
      <Button
        label={save.pending ? "Saving..." : "Save rating"}
        quiet
        disabled={save.pending || ratingHalf < 1 || (ratingHalf === mine && share === shared)}
        onPress={() => save.fire({ readId, ratingHalf, share })}
      />
      <Problem error={save.error} />
    </View>
  );
}

export function Ratings({ readId }: { readId: string }) {
  const ratings = useRatings(readId);
  if (!ratings) return null;
  const { mine, shared, rates, words, open, reveal } = ratings;
  return (
    <View style={{ marginTop: 24, gap: 10 }}>
      <SectionLabel>Ratings</SectionLabel>
      {rates ? (
        <MyRating key={`${mine} ${shared}`} readId={readId} mine={mine} shared={shared} />
      ) : null}
      {words ? <Line>{words}</Line> : null}
      {words && !open ? <Button label="Show them" quiet onPress={reveal} /> : null}
      {open?.ratings.map((r, i) => (
        <Line key={r.person?.id ?? i} tone="strong" size={14}>
          {personName(r.person)} · {starsWords(r.ratingHalf)}
        </Line>
      ))}
    </View>
  );
}
