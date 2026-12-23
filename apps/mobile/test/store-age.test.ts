import { expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({
  status: "SHARED" as string | null,
  range: { lowerBound: 13 as number | null, upperBound: 15 as number | null },
  sent: true,
  asked: false,
  run: vi.fn(),
  fire: vi.fn(),
}));
vi.mock("@foxing/client", () => ({
  useConfirmAdult: () => ({ run: store.fire, pending: false, error: null }),
  useSendAgeSignal: () => ({ run: store.run, pending: false, error: null }),
}));
vi.mock("expo-age-range", () => ({
  requestAgeSignalsAccessAsync: async () => {
    store.asked = true;
    return store.status;
  },
  requestAgeRangeAsync: async () => store.range,
}));
const effects = vi.hoisted(() => [] as { run: () => void; deps: unknown[] }[]);
vi.mock("react", () => ({
  useState: (v: unknown) => [v, () => {}],
  useEffect: (run: () => void, deps: unknown[]) => void effects.push({ run, deps }),
}));
vi.mock("react-native", () => ({ Platform: { OS: "android", Version: 36 } }));

const {
  ageSignal,
  stopsConfirm,
  useConfirmAdultHere: confirmHere,
  useStoreAge: storeAge,
} = await import("../lib/store-age");

async function tap(over: Partial<typeof store>, adult?: boolean) {
  Object.assign(
    store,
    { status: "SHARED", range: { lowerBound: 13, upperBound: 15 }, sent: true },
    over,
  );
  store.run.mockReset().mockImplementation(async () => (store.sent ? { ok: true } : undefined));
  store.fire.mockReset().mockImplementation(async () => ({ adultConfirmedAt: 1 }));
  return confirmHere().run(adult);
}

test("a reader who said 18 before is asked of the store again, and not for their word again", async () => {
  expect(await tap({ range: { lowerBound: 18, upperBound: null } }, true)).toBe(true);
  expect(store.run).toHaveBeenCalledWith({ source: "google", lowerBound: 18, upperBound: null });
  expect(store.fire).not.toHaveBeenCalled();
  // With no answer from the store their earlier word still stands.
  expect(await tap({ status: "NOT_SHARED" }, true)).toBe(true);
  // An under-18 answer that cannot be sent stops the step for them too.
  expect(await tap({ sent: false }, true)).toBe(false);
});

test("the tap sends the store's answer, then confirms", async () => {
  await tap({});
  expect(store.run).toHaveBeenCalledWith({ source: "google", lowerBound: 13, upperBound: 15 });
  expect(store.fire).toHaveBeenCalledTimes(1);
});

test("the tap does not confirm when an under-18 answer could not be sent", async () => {
  await tap({ sent: false });
  expect(store.fire).not.toHaveBeenCalled();
});

test("the tap confirms on the reader's word when the store will not say", async () => {
  await tap({ status: "NOT_SHARED" });
  expect(store.run).not.toHaveBeenCalled();
  expect(store.fire).toHaveBeenCalledTimes(1);
});

test("sends what Google Play or the App Store said, named by store", () => {
  expect(ageSignal("android", 36, { lowerBound: 13, upperBound: 15 })).toEqual({
    source: "google",
    lowerBound: 13,
    upperBound: 15,
  });
  expect(ageSignal("ios", 26, { lowerBound: 18, upperBound: null })).toEqual({
    source: "apple",
    lowerBound: 18,
    upperBound: null,
  });
});

test("sends nothing when the store gave no age", () => {
  expect(ageSignal("android", 36, { lowerBound: null, upperBound: null })).toBeNull();
});

test("sends nothing from an iPhone before iOS 26 or from the web, where the 18 is the library's own filler", () => {
  expect(ageSignal("ios", 18, { lowerBound: 18, upperBound: null })).toBeNull();
  expect(ageSignal("web", 0, { lowerBound: 18, upperBound: null })).toBeNull();
});

test("reads Apple's upper bound as the gate the reader is under, so under the 18 gate is sent as under 18", () => {
  expect(ageSignal("ios", 26, { lowerBound: null, upperBound: 18 })).toEqual({
    source: "apple",
    lowerBound: null,
    upperBound: 17,
  });
});

test("an under-18 answer that was not sent stops the confirm; a sent one, or an adult's, does not", () => {
  const under = { source: "google" as const, lowerBound: 13, upperBound: 15 };
  const adult = { source: "google" as const, lowerBound: 18, upperBound: null };
  expect(stopsConfirm(under, false)).toBe(true);
  expect(stopsConfirm(under, true)).toBe(false);
  expect(stopsConfirm(adult, false)).toBe(false);
  // Google's upper bound is the oldest age in the range, so an adult's range can carry one.
  expect(stopsConfirm({ ...adult, upperBound: 24 }, false)).toBe(false);
});

async function signIn(userId: string | undefined, over: Partial<typeof store> = {}) {
  Object.assign(store, { range: { lowerBound: 13, upperBound: 15 }, asked: false }, over);
  store.run.mockReset();
  effects.length = 0;
  storeAge(userId);
  effects.forEach((effect) => effect.run());
  await new Promise((done) => setTimeout(done));
}

test("a signed-in reader the store says is under 18 is told to the server, with no screen of Google's shown", async () => {
  await signIn("u1");
  expect(store.run).toHaveBeenCalledWith({ source: "google", lowerBound: 13, upperBound: 15 });
  expect(store.asked).toBe(false);
  // Asked again only for another reader.
  expect(effects[0].deps).toEqual(["u1", store.run]);
});

test("at sign-in nothing is sent for an adult, with nobody signed in, or with no answer", async () => {
  await signIn("u1", { range: { lowerBound: 18, upperBound: null } });
  expect(store.run).not.toHaveBeenCalled();
  await signIn(undefined);
  expect(store.run).not.toHaveBeenCalled();
  await signIn("u1", { range: { lowerBound: null, upperBound: null } });
  expect(store.run).not.toHaveBeenCalled();
});

test("Apple's range that starts at 18 is an adult's, whatever its upper gate", () => {
  expect(ageSignal("ios", 26, { lowerBound: 18, upperBound: 21 })).toEqual({
    source: "apple",
    lowerBound: 18,
    upperBound: null,
  });
});

test("the step stops when the server refuses the reader's word", async () => {
  Object.assign(store, { status: "NOT_SHARED" });
  store.fire.mockReset().mockImplementation(async () => undefined);
  expect(await confirmHere().run()).toBe(false);
});
