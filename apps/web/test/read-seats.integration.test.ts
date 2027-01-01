import { env } from "cloudflare:test";
import type * as W from "@foxing/types";
import { schema } from "@foxing/core";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  api,
  confirmAdult,
  freshReads,
  leaveRead,
  notes,
  patchRead,
  post,
  readPage,
  seatStatus,
  seedRead,
  setRead,
  setSeat,
} from "./reads-seed";
import { db, seatOf } from "./test-api";

beforeEach(freshReads);

describe("seat moves", () => {
  it("free: joins to active, and again changes nothing; leaves to left; joins again", async () => {
    const id = await seedRead("lead", "book", [-1]);
    const joined = await post<W.JoinResult>(`/reads/${id}/join`, "ann", { ownCopy: true });
    expect(joined.status).toBe(201);
    expect(joined.body.seat).toMatchObject({ status: "active", ownCopy: true, payBy: null });
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe("active");
    expect((await leaveRead(id, "ann")).status).toBe(200);
    expect(await seatStatus(id, "ann")).toBe("left");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe("active");
    expect((await leaveRead(id, "lead")).status).toBe(409); // the leader hands over or ends it
    expect((await leaveRead(id, "cy")).status).toBe(404);
  });

  it("approval on: requested, then approved to active or declined to left; only the leaders decide", async () => {
    const id = await seedRead("lead", "book", [-1], { memberApproval: true });
    for (const who of ["ann", "bob"]) {
      expect((await post<W.JoinResult>(`/reads/${id}/join`, who)).body.seat.status).toBe(
        "requested",
      );
    }
    // The leader is told of each request, with the read so a tap can open it.
    const asked = (await notes("lead")).filter((n) => n.type === "club_request");
    expect(asked).toHaveLength(2);
    for (const n of asked) expect(n.data).toMatchObject({ clubId: id });
    expect((await post(`/reads/${id}/seats/ann/approve`, "bob")).status).toBe(403);
    const approved = await post<{ person: W.ReadPerson }>(`/reads/${id}/seats/ann/approve`, "lead");
    expect(approved.body.person).toMatchObject({ userId: "ann", leading: { status: "active" } });
    expect((await post(`/reads/${id}/seats/ann/approve`, "lead")).status).toBe(409);
    expect((await post(`/reads/${id}/seats/bob/decline`, "lead")).status).toBe(200);
    expect(await seatStatus(id, "bob")).toBe("left");
    expect((await post(`/reads/${id}/seats/bob/decline`, "lead")).status).toBe(409);
    // Declined is left: asking again works as from none.
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "bob")).body.seat.status).toBe(
      "requested",
    );
    const [told] = await db()
      .select()
      .from(schema.notifications)
      .where(
        and(eq(schema.notifications.userId, "ann"), eq(schema.notifications.type, "club_approval")),
      );
    expect(told.data).toMatchObject({ clubId: id });
    // Joining is in the feed once the seat is real, not when it was asked for.
    const joined = await db()
      .select()
      .from(schema.activityEvents)
      .where(eq(schema.activityEvents.type, "joined_club"));
    expect(joined.map((e) => e.userId)).toEqual(["ann"]);
  });

  it("full: waitlisted, and approved only when a seat frees", async () => {
    const id = await seedRead("lead", "book", [-1], { seatLimit: 2 });
    await post(`/reads/${id}/join`, "ann");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "bob")).body.seat.status).toBe(
      "waitlisted",
    );
    expect((await post(`/reads/${id}/seats/bob/approve`, "lead")).body.code).toBe("read_full");
    await leaveRead(id, "ann");
    expect((await post(`/reads/${id}/seats/bob/approve`, "lead")).status).toBe(200);
    expect(await seatStatus(id, "bob")).toBe("active");
  });

  it("paid: joining or approval never makes a seat active; it waits unpaid, held by a deadline", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await setRead(id, { priceCents: 650, currency: "usd", priceKind: "monthly" });
    const joined = await post<W.JoinResult>(`/reads/${id}/join`, "ann");
    expect(joined.body.seat.status).toBe("pending_payment");
    const hold = (joined.body.seat.payBy ?? 0) - Date.now();
    expect(hold).toBeGreaterThan(34 * 60_000);
    expect(hold).toBeLessThanOrEqual(35 * 60_000);
    expect((await readPage(id, "ann")).body.view).toBe("public"); // no talk before paying
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe(
      "pending_payment",
    );

    await setRead(id, { memberApproval: true });
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "bob")).body.seat.status).toBe(
      "requested",
    );
    await post(`/reads/${id}/seats/bob/approve`, "lead");
    const approved = await seatOf(id, "bob");
    expect(approved?.status).toBe("pending_payment");
    const toPay = (approved?.payBy?.getTime() ?? 0) - Date.now();
    expect(toPay).toBeGreaterThan(71 * 3_600_000);
    expect(toPay).toBeLessThanOrEqual(72 * 3_600_000);

    // Paid for (the payment events write these): a past-due seat keeps its place; an ended one may pay again.
    await setSeat(id, "ann", { status: "past_due" });
    expect((await readPage(id, "ann")).body.view).toBe("seat");
    await setSeat(id, "ann", { status: "ended" });
    expect((await readPage(id, "ann")).body.view).toBe("public");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe(
      "requested",
    );
  });

  it("for adults: marked only by a leader of 18 or over, and joined only with the same confirm", async () => {
    const id = await seedRead("lead", "book", [1]);
    expect((await patchRead(id, "lead", { adultsOnly: true })).body.code).toBe("adult_required");
    await confirmAdult("lead");
    expect((await patchRead(id, "lead", { adultsOnly: true })).status).toBe(200);
    // Anyone can see the mark before they join.
    const shown = (await readPage(id, "ann")).body as W.ReadPublicPage;
    expect(shown.read.adultsOnly).toBe(true);
    const refused = await post(`/reads/${id}/join`, "ann");
    expect([refused.status, refused.body.code]).toEqual([403, "adult_required"]);
    expect(await seatStatus(id, "ann")).toBeUndefined();
    await confirmAdult("ann");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe("active");
  });

  it("removed: banned, never back by leaving or joining; the ban lifts to left, not to a seat", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "ann");
    const banned = await post<{ person: W.ReadPerson }>(`/reads/${id}/seats/ann/ban`, "lead", {
      reason: "spoilers",
    });
    expect(banned.body.person.leading).toMatchObject({ status: "banned", banReason: "spoilers" });
    expect((await readPage(id, "ann")).body.view).toBe("public");
    expect((await leaveRead(id, "ann")).status).toBe(403);
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(403);
    expect(await seatStatus(id, "ann")).toBe("banned");

    expect((await post(`/reads/${id}/seats/bob/unban`, "lead")).status).toBe(409);
    const lifted = await post<{ person: W.ReadPerson }>(`/reads/${id}/seats/ann/unban`, "lead");
    expect(lifted.body.person.leading).toMatchObject({ status: "left", bannedAt: null });
    expect((await readPage(id, "ann")).body.view).toBe("public");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe("active");
  });

  it("roles: the leader names co-leaders; a co-leader acts on readers, never on a leader", async () => {
    const id = await seedRead("lead", "book", [-1]);
    for (const who of ["co", "ann", "bob"]) await post(`/reads/${id}/join`, who);
    const role = (target: string, by: string, to: string) =>
      post<{ person: W.ReadPerson }>(`/reads/${id}/seats/${target}/role`, by, { role: to });
    expect((await role("co", "lead", "moderator")).body.person.role).toBe("moderator");
    expect((await role("ann", "co", "moderator")).status).toBe(403);
    expect((await role("lead", "lead", "member")).status).toBe(403);
    expect((await role("co", "lead", "owner")).status).toBe(422); // leadership moves by hand-over
    expect((await role("cy", "lead", "moderator")).status).toBe(404);

    const mute = (target: string, by: string, minutes = 60) =>
      post<{ person: W.ReadPerson }>(`/reads/${id}/seats/${target}/mute`, by, { minutes });
    expect((await mute("ann", "co")).body.person.leading?.mutedUntil).toBeGreaterThan(Date.now());
    expect(((await readPage(id, "ann")).body as W.ReadSeatPage).chapters[0].gate.write).toBe(false);
    expect((await mute("ann", "co", 0)).body.person.leading?.mutedUntil).toBeNull();
    expect((await mute("lead", "co")).status).toBe(403);
    expect((await mute("ann", "bob")).status).toBe(403);
    await role("bob", "lead", "moderator");
    expect((await post(`/reads/${id}/seats/bob/ban`, "co")).status).toBe(403); // not on each other
    expect((await post(`/reads/${id}/seats/bob/ban`, "lead")).status).toBe(200);
    expect((await seatOf(id, "bob"))?.role).toBe("member"); // a removed co-leader leads nothing

    // A co-leader edits the about text and the schedule, and nothing else of the read.
    expect((await patchRead(id, "co", { about: "New words." })).body.read.about).toBe("New words.");
    expect((await patchRead(id, "co", { title: "Mine now" })).status).toBe(403);
    expect((await patchRead(id, "ann", { about: "x" })).status).toBe(403);
    for (const move of ["publish", "finish", "cancel", "next"]) {
      expect((await post(`/reads/${id}/${move}`, "co", { title: "x" })).status).toBe(403);
    }
    expect((await post(`/reads/${id}/pause`, "co", { days: 1 })).status).toBe(200);
  });

  it("the people list: seats for a reader, with progress for the leaders and each status when they ask, no one blocked", async () => {
    const id = await seedRead("lead", "book", [-1], { memberApproval: true });
    for (const who of ["ann", "bob", "cy"]) await post(`/reads/${id}/join`, who);
    for (const who of ["ann", "bob"]) await post(`/reads/${id}/seats/${who}/approve`, "lead");
    const people = async (user: string, query = "") =>
      (await api<W.ReadPeoplePage>(`/reads/${id}/people${query}`, { user })).body.people;
    const seen = await people("ann");
    expect(seen.map((p) => p.userId).sort()).toEqual(["ann", "bob", "lead"]);
    expect(seen.every((p) => p.leading === undefined)).toBe(true);
    expect((await people("ann", "?status=requested")).map((p) => p.userId).sort()).toEqual([
      "ann",
      "bob",
      "lead",
    ]);
    const waiting = await people("lead", "?status=requested");
    expect(waiting.map((p) => [p.userId, p.leading?.status])).toEqual([["cy", "requested"]]);
    expect((await people("lead")).map((p) => p.userId).sort()).toEqual(["ann", "bob", "lead"]);
    await db().insert(schema.blocks).values({ blockerId: "ann", blockedId: "bob" });
    expect((await people("ann")).map((p) => p.userId).sort()).toEqual(["ann", "lead"]);
    expect(await people("lead")).toHaveLength(3); // a leader still sees a blocked reader
  });

  it("an email goes to the leader alone, for a current seat whose reader ticked the box at 18 or over", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "co");
    await post(`/reads/${id}/seats/co/role`, "lead", { role: "moderator" });
    expect((await post(`/reads/${id}/join`, "ann", { shareEmail: true })).body.code).toBe(
      "adult_required",
    );
    expect(await seatOf(id, "ann")).toBeUndefined();
    await confirmAdult("ann");
    await post(`/reads/${id}/join`, "ann", { shareEmail: true });
    await post(`/reads/${id}/join`, "bob");
    const emails = () => api<W.ReadEmails>(`/reads/${id}/emails`, { user: "lead" });
    expect((await emails()).body.emails).toEqual([
      {
        userId: "ann",
        name: "ann",
        email: "ann@example.com",
        sharedAt: expect.any(Number),
        joinedAt: expect.any(Number),
      },
    ]);
    expect((await api(`/reads/${id}/emails`, { user: "co" })).status).toBe(403);
    expect((await api(`/reads/${id}/emails`, { user: "bob" })).status).toBe(403);
    expect((await api(`/reads/${id}/emails`, { user: "cy" })).status).toBe(404);

    const csv = await post(`/reads/${id}/emails/export`, "lead");
    expect(csv.text).toContain("ann@example.com");
    expect(csv.text).not.toContain("bob@example.com");
    // Each look and each file is written down: whose addresses were seen is a record, not a guess.
    const seen = await db().select().from(schema.adminAuditLog);
    expect(seen.map((r) => `${r.actor} ${r.action}`).sort()).toEqual([
      "lead read.emails.export",
      "lead read.emails.read",
    ]);
    expect((await post(`/reads/${id}/emails/export`, "co")).status).toBe(403);
    // With no record to be had, no addresses leave.
    await env.DB.exec(
      "CREATE TRIGGER no_audit BEFORE INSERT ON admin_audit_log BEGIN SELECT RAISE(ABORT, 'full'); END",
    );
    const unrecorded = await post(`/reads/${id}/emails/export`, "lead");
    await env.DB.exec("DROP TRIGGER no_audit");
    expect(unrecorded.status).toBe(503);

    // The reader unticks it, or leaves: the address is gone from the leader's list at once.
    const seat = await api<{ seat: W.MySeat }>(`/reads/${id}/seats/me`, {
      method: "PATCH",
      user: "ann",
      body: { shareEmail: false },
    });
    expect(seat.body.seat).toMatchObject({ shareEmail: false, shareEmailAt: null });
    expect((await emails()).body.emails).toEqual([]);
    await api(`/reads/${id}/seats/me`, {
      method: "PATCH",
      user: "ann",
      body: { shareEmail: true },
    });
    await leaveRead(id, "ann");
    expect((await emails()).body.emails).toEqual([]);
    expect((await seatOf(id, "ann"))?.shareEmail).toBe(false);
  });
});
