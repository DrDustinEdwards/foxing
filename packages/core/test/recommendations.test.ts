import { describe, expect, it } from "vitest";
import type { RecCandidate } from "../src/repositories";
import { buildSignals, rankCandidates, type RankSignals } from "../src/domain/recommendations";

function cand(over: Partial<RecCandidate> & { id: string }): RecCandidate {
  return {
    slug: over.id,
    title: over.id,
    author: "Anon",
    authorSlug: null,
    coverUrl: "cover",
    publicationYear: 1900,
    yearLabel: null,
    subjects: [],
    weightedRating: null,
    ratingCount: 0,
    isStaffPick: false,
    ...over,
  };
}

const NO_SIGNALS: RankSignals = {
  favoriteGenres: [],
  behaviorGenres: [],
  favoriteAuthors: [],
  exampleByAuthor: {},
};

describe("rankCandidates - tier 1 (taste) and baseline", () => {
  it("with no signals, award + highly-rated books float to the top with generic reasons", () => {
    const candidates = [
      cand({ id: "plain", weightedRating: 3.6, ratingCount: 10 }),
      cand({ id: "unrated" }),
      cand({ id: "award", weightedRating: 4, ratingCount: 50 }),
    ];
    const ranked = rankCandidates(candidates, NO_SIGNALS, new Set(["award"]));
    expect(ranked[0].candidate.id).toBe("award");
    expect(ranked[0].reason).toBe("Award winner");
    // The non-award book falls back to the generic reason, never a fake personal one.
    expect(ranked[1].reason).toBe("Loved by readers");
    expect(ranked[2].reason).toBe("From Foxing's classics");
  });

  it("seeds from favourite_genres: a genre match outranks an unrelated book", () => {
    const signals: RankSignals = { ...NO_SIGNALS, favoriteGenres: ["Gothic"] };
    const candidates = [
      cand({ id: "unrelated", weightedRating: 3.5, ratingCount: 20, subjects: ["Romance"] }),
      cand({ id: "gothic", weightedRating: 3, ratingCount: 5, subjects: ["gothic"] }),
    ];
    const ranked = rankCandidates(candidates, signals, new Set());
    expect(ranked[0].candidate.id).toBe("gothic");
    expect(ranked[0].reason).toBe("Popular in gothic");
  });

  it("an award winner in a favorite genre reads as 'Award winner in <genre>'", () => {
    const signals: RankSignals = { ...NO_SIGNALS, favoriteGenres: ["Gothic"] };
    const ranked = rankCandidates(
      [cand({ id: "g", subjects: ["Gothic"], weightedRating: 4 })],
      signals,
      new Set(["g"]),
    );
    expect(ranked[0].reason).toBe("Award winner in Gothic");
  });
});

describe("buildSignals", () => {
  const book = (bookId: string, author: string, subjects: string[]) => ({
    bookId,
    title: bookId,
    author,
    subjects,
    sourceType: "catalog",
    aiAllowed: null,
  });
  it("counts an author after two books or one high rating, and nothing of a book rated low", () => {
    const eyre = book("eyre", "Charlotte Brontë", ["Gothic"]);
    const dull = book("dull", "A Bore", ["Sermons"]);
    const finished = [
      eyre,
      dull,
      book("emma", "Jane Austen", []),
      book("sanditon", "Jane Austen", []),
    ];
    const signals = buildSignals([], finished, [{ ...dull, ratingHalf: 2 }]);
    expect(signals.favoriteAuthors).toEqual(["Jane Austen"]);
    expect(signals.behaviorGenres).toEqual(["Gothic"]);
    expect(buildSignals([], [eyre], [{ ...eyre, ratingHalf: 9 }]).favoriteAuthors).toEqual([
      "Charlotte Brontë",
    ]);
  });
});

describe("rankCandidates - tier 2 (behavior) boosting", () => {
  it("uses the rated title when the author has a highly-rated example", () => {
    const signals: RankSignals = {
      ...NO_SIGNALS,
      favoriteAuthors: ["mary shelley"],
      exampleByAuthor: { "mary shelley": { title: "Frankenstein", rated: true } },
    };
    const ranked = rankCandidates(
      [cand({ id: "shelley", author: "Mary Shelley" })],
      signals,
      new Set(),
    );
    expect(ranked[0].reason).toBe("Because you rated Frankenstein highly");
  });

  it("boosts a genre the reader actually reads with a behavior reason", () => {
    const signals: RankSignals = { ...NO_SIGNALS, behaviorGenres: ["Gothic"] };
    const ranked = rankCandidates([cand({ id: "g", subjects: ["Gothic"] })], signals, new Set());
    expect(ranked[0].reason).toBe("More Gothic, which you read");
    const slugs = { ...NO_SIGNALS, behaviorGenres: ["literary-fiction"] };
    const [named] = rankCandidates(
      [cand({ id: "l", subjects: ["literary-fiction"] })],
      slugs,
      new Set(),
    );
    expect(named.reason).toBe("More Literary fiction, which you read");
  });
});
