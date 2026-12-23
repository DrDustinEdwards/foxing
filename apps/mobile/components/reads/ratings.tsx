// The ratings a read's people chose to share: your own first, then everyone's once you have finished the book or ask to see.
import { useReadRatings, useShareRating } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { ratingsWords, starsWords } from "@foxing/client/talk-words";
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
  const [show, setShow] = useState(false);
  const ratings = useReadRatings(readId, show).data;
  if (!ratings) return null;
  const { mine, shared, finished, count, open } = ratings;
  // Before the end there is nothing to rate; a rating someone already shared still shows as a count.
  if (!finished && count === 0 && mine === null) return null;
  const words = ratingsWords(ratings);
  return (
    <View style={{ marginTop: 24, gap: 10 }}>
      <SectionLabel>Ratings</SectionLabel>
      {finished || mine !== null ? (
        <MyRating key={`${mine} ${shared}`} readId={readId} mine={mine} shared={shared} />
      ) : null}
      {words ? <Line>{words}</Line> : null}
      {words && !open ? <Button label="Show them" quiet onPress={() => setShow(true)} /> : null}
      {open?.ratings.map((r, i) => (
        <Line key={r.person?.id ?? i} tone="strong" size={14}>
          {personName(r.person)} · {starsWords(r.ratingHalf)}
        </Line>
      ))}
    </View>
  );
}
