import { expect, test, vi } from "vitest";

vi.mock("@foxing/client", () => ({}));
vi.mock("expo-age-range", () => ({}));
vi.mock("react-native", () => ({ Platform: { OS: "android", Version: 36 } }));

const { ageSignal, stopsConfirm } = await import("../lib/store-age");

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
});
