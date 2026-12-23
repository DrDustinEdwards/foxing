import { describe, expect, it } from "vitest";
import { signInFrom } from "~/lib/sign-in-path";

const next = (address: string) =>
  new URL(
    signInFrom(new Request(`https://foxing.app${address}`), "/onboarding"),
    "https://x",
  ).searchParams.get("next");

describe("the address to come back to after signing in", () => {
  it("is the page's, also when a move within the site asked for its data", () => {
    expect(next("/me")).toBe("/me");
    expect(next("/me.data")).toBe("/me");
    expect(next("/reads/_.data")).toBe("/reads/");
    expect(next("/_root.data")).toBe("/");
    expect(next("/search.data?q=a&_routes=root")).toBe("/search?q=a");
  });
});
