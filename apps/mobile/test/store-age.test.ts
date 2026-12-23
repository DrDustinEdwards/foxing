import { act } from "react";
import { expect, test, vi } from "vitest";
import { renderHook } from "../../../packages/client/test/render-hook";

const store = vi.hoisted(() => ({
  status: "SHARED" as string | null,
  range: { lowerBound: 13 as number | null, upperBound: 15 as number | null },
  sent: true,
  asked: false,
  eligible: true,
  failure: null as string | null,
  run: vi.fn(),
  fire: vi.fn(),
}));
vi.mock("@foxing/client", () => ({
  useConfirmAdult: () => ({ run: store.fire, pending: false, error: null }),
  useSendAgeSignal: () => ({ run: store.run, pending: false, error: null }),
}));
const reported = vi.hoisted(() => vi.fn());
vi.mock("@sentry/react-native", () => ({ captureException: reported }));
vi.mock("expo-age-range", () => ({
  isEligibleForAgeFeaturesAsync: async () => store.eligible,
  requestAgeSignalsAccessAsync: async () => {
    store.asked = true;
    return store.status;
  },
  requestAgeRangeAsync: async () => {
    if (store.failure) throw Object.assign(new Error("store"), { code: store.failure });
    return store.range;
  },
}));
const Platform = vi.hoisted(() => ({ OS: "android", Version: 36 as number | string }));
vi.mock("react-native", () => ({ Platform }));

const { ageSignal, stopsConfirm, useConfirmAdultHere, useStoreAge } =
  await import("../lib/store-age");

const confirm = (adult?: boolean) => {
  const hook = renderHook(useConfirmAdultHere);
  return act(() => hook.now.run(adult));
};

async function tap(over: Partial<typeof store>, adult?: boolean) {
  Object.assign(
    store,
    { status: "SHARED", range: { lowerBound: 13, upperBound: 15 }, sent: true },
    over,
  );
  store.run.mockReset().mockImplementation(async () => (store.sent ? { ok: true } : undefined));
  store.fire.mockReset().mockImplementation(async () => ({ adultConfirmedAt: 1 }));
  return confirm(adult);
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
  const hook = renderHook(() => useStoreAge(userId));
  await act(() => new Promise((done) => setTimeout(done)));
  hook.rerender();
  await act(() => new Promise((done) => setTimeout(done)));
}

test("a signed-in reader the store says is under 18 is told to the server, with no screen of Google's shown", async () => {
  await signIn("u1");
  expect(store.run).toHaveBeenCalledWith({ source: "google", lowerBound: 13, upperBound: 15 });
  expect(store.asked).toBe(false);
  // Another render of the same reader does not ask again.
  expect(store.run).toHaveBeenCalledTimes(1);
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
  expect(await confirm()).toBe(false);
});

test("an iPhone is asked at sign-in only where age rules apply, and only a store that broke is reported", async () => {
  Object.assign(Platform, { OS: "ios", Version: "26.1" });
  const range = { lowerBound: null, upperBound: 18 };
  await signIn("u1", { range });
  expect(store.run).toHaveBeenCalledWith({ source: "apple", lowerBound: null, upperBound: 17 });
  await signIn("u1", { range, eligible: false });
  expect(store.run).not.toHaveBeenCalled();
  await signIn("u1", { eligible: true, failure: "ERR_AGE_RANGE_USER_DECLINED" });
  expect(reported).not.toHaveBeenCalled();
  await signIn("u1", { failure: "ERR_AGE_RANGE_INVALID_REQUEST" });
  expect(reported).toHaveBeenCalledTimes(1);
  store.failure = null;
  Object.assign(Platform, { OS: "android", Version: 36 });
});
