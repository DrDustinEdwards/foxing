import { describe, expect, it } from "vitest";
import {
  approvedStatus,
  canActOn,
  canJoinFrom,
  canApprove,
  canModerate,
  canSetRole,
  canUnban,
  isActiveMember,
  rankSuccessors,
  resolveJoinStatus,
} from "../src/domain/membership";

describe("role helpers", () => {
  it("a seat is active or past due, and nothing else", () => {
    expect(isActiveMember("active")).toBe(true);
    expect(isActiveMember("past_due")).toBe(true);
    for (const s of [
      "invited",
      "requested",
      "waitlisted",
      "pending_payment",
      "ended",
      "banned",
      "left",
      null,
      undefined,
    ]) {
      expect(isActiveMember(s as string)).toBe(false);
    }
  });

  it("joins from no seat, left, invited or ended only", () => {
    for (const s of [null, undefined, "left", "invited", "ended"])
      expect(canJoinFrom(s)).toBe(true);
    for (const s of ["active", "past_due", "requested", "waitlisted", "pending_payment", "banned"])
      expect(canJoinFrom(s)).toBe(false);
  });

  it("owners and moderators can moderate", () => {
    expect(canModerate("owner")).toBe(true);
    expect(canModerate("moderator")).toBe(true);
    expect(canModerate("member")).toBe(false);
    expect(canModerate(null)).toBe(false);
  });
});

describe("resolveJoinStatus", () => {
  it("waitlists when the club is at capacity", () => {
    expect(resolveJoinStatus({ memberApproval: false, maxMembers: 5 }, 5)).toBe("waitlisted");
  });

  it("a paid seat is never active from joining or approval", () => {
    const paid = { memberApproval: false, maxMembers: null, paid: true };
    expect(resolveJoinStatus(paid, 0)).toBe("pending_payment");
    expect(resolveJoinStatus({ ...paid, memberApproval: true }, 0)).toBe("requested");
    expect(resolveJoinStatus({ ...paid, maxMembers: 1 }, 1)).toBe("waitlisted");
    expect(approvedStatus(true)).toBe("pending_payment");
    expect(approvedStatus(false)).toBe("active");
  });

  it("an invitation is the leader's approval already, but not a seat past the limit", () => {
    const read = { memberApproval: true, maxMembers: 2, invited: true };
    expect(resolveJoinStatus(read, 1)).toBe("active");
    expect(resolveJoinStatus(read, 2)).toBe("waitlisted");
  });
});

describe("moderation guards", () => {
  it("approves only pending statuses", () => {
    expect(canApprove("requested")).toBe(true);
    expect(canApprove("waitlisted")).toBe(true);
    expect(canApprove("active")).toBe(false);
    expect(canApprove("banned")).toBe(false);
  });

  it("unbans only banned members", () => {
    expect(canUnban("banned")).toBe(true);
    expect(canUnban("active")).toBe(false);
  });

  it("owner acts on anyone but an owner; moderator only on members", () => {
    expect(canActOn("owner", "moderator")).toBe(true);
    expect(canActOn("owner", "member")).toBe(true);
    expect(canActOn("owner", "owner")).toBe(false);
    expect(canActOn("moderator", "member")).toBe(true);
    expect(canActOn("moderator", "moderator")).toBe(false);
    expect(canActOn("member", "member")).toBe(false);
  });

  it("only the owner sets roles, and never to/from owner", () => {
    expect(canSetRole("owner", "member", "moderator")).toBe(true);
    expect(canSetRole("owner", "moderator", "member")).toBe(true);
    expect(canSetRole("owner", "member", "owner")).toBe(false);
    expect(canSetRole("owner", "owner", "member")).toBe(false);
    expect(canSetRole("moderator", "member", "moderator")).toBe(false);
  });
});

describe("rankSuccessors", () => {
  const m = (userId: string, role: string, day: number, status = "active") => ({
    userId,
    role,
    status,
    joinedAt: new Date(2026, 0, day),
  });
  it("puts moderators first, then earlier joiners, and leaves out the leaver and inactive members", () => {
    const members = [
      m("owner", "owner", 1),
      m("late", "member", 9),
      m("early", "member", 2),
      m("mod", "moderator", 5),
      m("banned", "moderator", 3, "banned"),
      m("asked", "member", 1, "requested"),
    ];
    expect(rankSuccessors(members, "owner").map((x) => x.userId)).toEqual(["mod", "early", "late"]);
    expect(rankSuccessors([m("owner", "owner", 1)], "owner")).toEqual([]);
  });
});
