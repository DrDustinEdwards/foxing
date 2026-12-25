// The ratings a read's people chose to share: your own first, then everyone's once you have finished the book or ask to see.
import { useRatings, useShareRating } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { starsWords } from "@foxing/client/talk-words";
import { RatingInput } from "capsomer/react/rating";
import "capsomer/rating.css";
import { useState } from "react";
import { FormError, Status } from "~/components/ui";

export function Ratings({ readId }: { readId: string }) {
  const ratings = useRatings(readId);
  const share = useShareRating();
  const [none, setNone] = useState(false);
  const [saved, setSaved] = useState(false);
  if (!ratings) return null;
  const { mine, shared, rates, words, open, reveal } = ratings;

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        Ratings
      </h2>
      {rates ? (
        <form
          className="cap-stack"
          data-gap="3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const ratingHalf = Math.round(Number(form.get("ratingHalf")) * 2);
            setNone(ratingHalf < 1);
            setSaved(false);
            if (ratingHalf >= 1)
              void share
                .run({ readId, ratingHalf, share: form.get("share") === "on" })
                .then((done) => setSaved(!!done));
          }}
        >
          <RatingInput name="ratingHalf" label="Your rating" defaultValue={(mine ?? 0) / 2} />
          <label className="cap-cluster" data-gap="3">
            <input type="checkbox" name="share" defaultChecked={shared || mine === null} />
            <span className="cap-text" data-size="small" data-face="ui">
              Share it with everyone here
            </span>
          </label>
          <button type="submit" className="cap-btn" data-size="sm" disabled={share.pending}>
            {share.pending ? "Saving..." : "Save rating"}
          </button>
          <Status>{saved ? "Saved." : null}</Status>
          <FormError error={none ? "Choose your stars first." : share.error} />
        </form>
      ) : null}
      {words ? (
        <p className="cap-text" data-size="small" data-face="ui">
          {words}{" "}
          {open ? null : (
            <button type="button" className="fx-ui-accent" onClick={reveal}>
              Show them
            </button>
          )}
        </p>
      ) : null}
      {open && open.ratings.length > 0 ? (
        <ul className="cap-stack" data-gap="2">
          {open.ratings.map((r, i) => (
            <li key={r.person?.id ?? i} className="cap-text" data-size="small" data-face="ui">
              {personName(r.person)} · {starsWords(r.ratingHalf)}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
