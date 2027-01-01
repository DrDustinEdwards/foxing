import { expect, test, vi } from "vitest";

// The hook's parts run once, as on the reader's first render.
vi.mock("react", () => ({
  useState: <T>(v: T | (() => T)) => [typeof v === "function" ? (v as () => T)() : v, () => {}],
  useRef: <T>(current: T) => ({ current }),
  useEffect: () => {},
  useLayoutEffect: () => {},
}));
vi.mock("react-native", () => ({ AppState: {} }));
vi.mock("@/components/reader/readium-helpers", () => ({
  decodeLocator: (spot?: string) => (spot ? { href: spot } : null),
}));
vi.mock("@/lib/user-prefs", () => ({ setUserPrefs: async () => {} }));

const { useReadingProgress } = await import("../components/reader/use-reading-progress");

test("an unchanged place is queued once, so it never outdates a newer one from another device", () => {
  const saved: unknown[] = [];
  const reader = useReadingProgress({
    writes: { saveBook: (f: unknown) => void saved.push(f) } as never,
    recordPosition: () => {},
  });
  const page = (spot: string) => ({ spot, fraction: 0.5, words: 100, jumped: true });

  reader.onSettle(page("p1"));
  // The five-minute save, on a page the reader has not left.
  expect(reader.saveProgress()).toBe(true);
  reader.saveProgress();
  expect(saved).toHaveLength(1);
  reader.onSettle(page("p2"));
  reader.saveProgress();
  expect(saved).toHaveLength(2);
});
