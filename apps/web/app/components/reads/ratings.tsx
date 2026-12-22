// The ratings a read's people chose to share: your own first, then everyone's once you have finished the book or ask to see.
import { useReadRatings, useShareRating } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { RatingInput } from "capsomer/react/rating";
import "capsomer/rating.css";
import { useState } from "react";
import { FormError } from "~/components/ui";

const stars = (half: number) => `${half / 2} of 5`;

export function Ratings({ readId }: { readId: string }) {
  const [show, setShow] = useState(false);
  const ratings = useReadRatings(readId, show).data;
  const share = useShareRating();
  if (!ratings) return null;
  const { mine, shared, finished, count, open } = ratings;
  // Before the end there is nothing to rate; a rating someone already shared still shows as a count.
  if (!finished && count === 0 && mine === null) return null;
  const others = count - (shared ? 1 : 0);

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        Ratings
      </h2>
      {finished || mine !== null ? (
        <form
          className="cap-stack"
          data-gap="3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const ratingHalf = Math.round(Number(form.get("ratingHalf")) * 2);
            if (ratingHalf >= 1)
              share.fire({ readId, ratingHalf, share: form.get("share") === "on" });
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
          <FormError error={share.error} />
        </form>
      ) : null}
      {open ? (
        open.ratings.length === 0 ? (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Nobody has shared a rating yet.
          </p>
        ) : (
          <>
            <p className="cap-text" data-face="ui">
              {open.averageHalf === null ? "" : `Average ${stars(open.averageHalf)}`} from {count}{" "}
              {count === 1 ? "reader" : "readers"}
            </p>
            <ul className="cap-stack" data-gap="2">
              {open.ratings.map((r, i) => (
                <li key={r.person?.id ?? i} className="cap-text" data-size="small" data-face="ui">
                  {personName(r.person)} · {stars(r.ratingHalf)}
                </li>
              ))}
            </ul>
          </>
        )
      ) : others > 0 ? (
        <p className="cap-text" data-size="small" data-face="ui">
          {others === 1 ? "1 other reader has" : `${others} other readers have`} shared a rating.
          They stay covered until you finish the book.{" "}
          <button type="button" className="fx-club-sections-btn-2" onClick={() => setShow(true)}>
            Show them
          </button>
        </p>
      ) : null}
    </section>
  );
}
