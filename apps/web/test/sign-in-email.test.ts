import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { MagicLinkForm } from "~/components/email-sign-in";
import { signOutToHome } from "~/lib/auth-client";
import { readRecent, RECENT_KEY } from "~/lib/search-commands";

const mounts = vi.hoisted(() => vi.fn(() => () => {}));
vi.mock("@dustinedwards/site-runtime/turnstile", () => ({ mountTurnstile: mounts }));
vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({ signIn: { magicLink: async () => ({}) }, signOut: async () => ({}) }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("signing in by email", () => {
  it("draws the bot check again on the form that comes back for another send", async () => {
    vi.stubGlobal(
      "FormData",
      class {
        get = () => "reader@example.com";
      },
    );
    let root!: ReturnType<typeof create>;
    await act(async () => {
      root = create(createElement(MagicLinkForm, { turnstileSiteKey: "key", via: null }), {
        createNodeMock: () => ({}),
      });
    });
    expect(mounts).toHaveBeenCalledTimes(1);
    await act(async () => root.root.findByType("form").props.onSubmit({ preventDefault() {} }));
    const again = root.root
      .findAllByType("button")
      .find((b) => b.props.children === "Use a different email or send again")!;
    await act(async () => again.props.onClick());
    expect(mounts).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("forgets the recent searches on signing out", async () => {
    const stored = new Map([[RECENT_KEY, '["a private search"]']]);
    vi.stubGlobal("window", { location: { assign: () => {} } });
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
    });
    expect(readRecent()).toEqual(["a private search"]);
    await signOutToHome();
    expect(readRecent()).toEqual([]);
    vi.unstubAllGlobals();
  });
});
