import { describe, expect, it } from "vitest";
import { clubInviteUrl, inviteCodeFrom, webUrlOrNull } from "../lib/web-url";

describe("inviteCodeFrom", () => {
  it("reads a bare code in any case", () => {
    expect(inviteCodeFrom("  abc123 ")).toBe("ABC123");
  });

  it("reads the code from an invite link, with or without a scheme or a trailing slash", () => {
    expect(inviteCodeFrom("https://foxing.app/join/abc123")).toBe("ABC123");
    expect(inviteCodeFrom("foxing.app/join/ABC123/")).toBe("ABC123");
  });

  it("ignores what a share added after ? or #", () => {
    expect(inviteCodeFrom("https://foxing.app/join/abc123?utm_source=share")).toBe("ABC123");
    expect(inviteCodeFrom("https://foxing.app/join/abc123#top")).toBe("ABC123");
  });

  it("is empty for nothing", () => {
    expect(inviteCodeFrom("   ")).toBe("");
  });
});

describe("clubInviteUrl", () => {
  it("is the invite link when the club has a code, else its page", () => {
    expect(clubInviteUrl({ id: "c1", slug: "night-owls", joinCode: "ABC123" })).toBe(
      "foxing.app/join/ABC123",
    );
    expect(clubInviteUrl({ id: "c1", slug: "night-owls" })).toBe("foxing.app/clubs/night-owls");
    expect(clubInviteUrl({ id: "c1" })).toBe("foxing.app/clubs/c1");
  });
});

describe("webUrlOrNull", () => {
  it("keeps http and https links and refuses every other scheme", () => {
    expect(webUrlOrNull(" https://foxing.app/x ")).toBe("https://foxing.app/x");
    expect(webUrlOrNull("tel:5551234")).toBeNull();
    expect(webUrlOrNull("not a link")).toBeNull();
    expect(webUrlOrNull(null)).toBeNull();
  });
});
