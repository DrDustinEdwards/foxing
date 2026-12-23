import { describe, expect, it } from "vitest";
import {
  CACHED_ACTION_NAMES,
  COMPANION_REGISTRY,
  type CompanionContext,
  getCompanionAction,
  PLUS_ACTION_NAMES,
} from "../src/companion/registry";
import { estimateCostCents, MODELS } from "../src/companion/models";
import { fitReading } from "../src/companion/reading";

const FIXTURE_BOOK = {
  id: "book-1",
  title: "Pride and Prejudice",
  author: "Jane Austen",
  description: "A comedy of manners.",
  publicationYear: 1813,
  subjects: ["fiction", "romance"],
};

function fixtureContext(overrides: Partial<CompanionContext> = {}): CompanionContext {
  return {
    action: overrides.action ?? "chat",
    book: FIXTURE_BOOK,
    reading: {
      digests: [{ title: "Chapter 1", summary: "The Bennets hear of Bingley.", characters: [] }],
      open: { title: "Chapter 2", text: "Mr. Bennet was among the earliest" },
      leaderNotes: [{ chapter: "Chapter 1", text: "Watch how Mrs. Bennet talks." }],
      unread: 0,
    },
    selection: { text: "It is a truth universally acknowledged" },
    message: "What do you think of Mr. Darcy?",
    targetLanguage: "Spanish",
    history: [],
    ...overrides,
  };
}

describe("companion registry integrity", () => {
  it("has no duplicate action names", () => {
    const names = COMPANION_REGISTRY.map((a) => a.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("assigns tier consistently with the action's list membership, and every action is in exactly one list", () => {
    for (const action of COMPANION_REGISTRY) {
      const plus = PLUS_ACTION_NAMES.includes(action.name);
      const cached = CACHED_ACTION_NAMES.includes(action.name);
      if (plus) expect(action.tier).toBe("plus");
      if (cached) expect(action.tier).toBe("free-cached");
      // An action with another tier (free, say) belongs in neither list; plus and cached ones in exactly one.
      expect(plus && cached).toBe(false);
      expect(plus || cached).toBe(action.tier === "plus" || action.tier === "free-cached");
    }
  });

  it("assigns every action a role that resolves to a pinned model", () => {
    for (const action of COMPANION_REGISTRY) {
      expect(Object.keys(MODELS)).toContain(action.role);
    }
  });
});

describe("buildContext / systemPrompt per action", () => {
  it("every action produces non-empty context and system prompt against a full fixture", () => {
    for (const action of COMPANION_REGISTRY) {
      const ctx = fixtureContext({ action: action.name });
      const system = action.systemPrompt(ctx);
      const { userContent } = action.buildContext(ctx);
      expect(system.trim().length).toBeGreaterThan(0);
      expect(userContent.trim().length).toBeGreaterThan(0);
    }
  });

  it("selection-only actions throw a clear error when no selection is present", () => {
    const wordLookup = getCompanionAction("word_lookup");
    const ctx = fixtureContext({ action: "word_lookup", selection: null });
    expect(() => wordLookup?.buildContext(ctx)).toThrow(/requires a text selection/);
  });

  it("chat falls back to a generic opener when the user sends no message", () => {
    const chat = getCompanionAction("chat");
    const ctx = fixtureContext({ action: "chat", message: null });
    const { userContent } = chat?.buildContext(ctx) ?? { userContent: "" };
    expect(userContent.length).toBeGreaterThan(0);
  });
});

describe("what the reader has read", () => {
  it("reaches the model as data in the system prompt, with the rule against anything later, and not at all for a word lookup", () => {
    const system = getCompanionAction("chat")?.systemPrompt(fixtureContext()) ?? "";
    expect(system).toMatch(/Use nothing from later in the book/);
    expect(system).toContain("The Bennets hear of Bingley.");
    expect(system).toContain("Mr. Bennet was among the earliest");
    expect(system).toContain("Watch how Mrs. Bennet talks.");
    const lookup = getCompanionAction("word_lookup")?.systemPrompt(fixtureContext()) ?? "";
    expect(lookup).not.toContain("Bingley");
  });

  it("fits the cap by shortening the oldest summaries first and keeping the end of the open chapter", () => {
    const digest = (n: number) => ({
      title: `Chapter ${n}`,
      summary: `First sentence of ${n}. ${"More. ".repeat(50)}`,
      characters: [{ name: "A", description: "x".repeat(100) }],
    });
    const fitted = fitReading(
      {
        digests: [digest(1), digest(2), digest(3)],
        open: { title: "Chapter 4", text: `START ${"y".repeat(2000)} END` },
        leaderNotes: [],
        unread: 0,
      },
      2000,
    );
    expect(fitted.open?.text.endsWith("END")).toBe(true);
    expect(fitted.open?.text).not.toContain("START");
    expect(fitted.digests.at(-1)).toEqual(digest(3));
    expect(fitted.digests[0]?.summary ?? "").not.toContain("More.");
  });
});

describe("leader notes in the reading", () => {
  it("keep to their share of the cap, the newest kept whole", () => {
    const leaderNotes = ["one", "two"].map((chapter) => ({ chapter, text: "n".repeat(300) }));
    const fitted = fitReading({ digests: [], open: null, leaderNotes, unread: 0 }, 2000);
    expect(fitted.leaderNotes.map((n) => [n.chapter, n.text.length])).toEqual([
      ["one", 94],
      ["two", 300],
    ]);
  });
});

describe("model-role resolution", () => {
  it("resolves every role to a pinned model id, never a family alias", () => {
    for (const model of Object.values(MODELS)) {
      expect(model).toMatch(/^claude-[a-z]+-\d+(-\d+)*$/);
    }
  });
});

describe("call cost", () => {
  it("prices cache reads and writes, which a cached companion turn is mostly made of", () => {
    const uncached = estimateCostCents("standard", {
      input: 100,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cacheWrite1h: 0,
    });
    const cached = estimateCostCents("standard", {
      input: 100,
      output: 0,
      cacheRead: 200_000,
      cacheWrite: 50_000,
      cacheWrite1h: 0,
    });
    // 100 x $2 + 200,000 reads x $0.10 + 50,000 writes x $2.50 per million = $0.1452, rounded up.
    expect(uncached).toBe(1);
    expect(cached).toBe(15);
  });
});
