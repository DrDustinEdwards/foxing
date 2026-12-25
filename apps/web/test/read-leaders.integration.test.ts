import type * as W from "@foxing/types";
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  api,
  freshReads,
  leaveRead,
  post,
  readPage,
  seatStatus,
  seedChapters,
  seedRead,
  setRead,
  setSeat,
} from "./reads-seed";
import { db, seatOf } from "./test-api";

type Read = { read: W.ReadInfo };

beforeEach(freshReads);

describe("the leader changes", () => {
  it("hands the read over whole: the new leader leads, the old one stays as a co-leader, chapter threads follow", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "ann");
    await db()
      .insert(schema.clubThreads)
      .values([
        { id: "t-chapter", clubId: id, authorId: "lead", title: "Chapter 1", chapterId: "book-1" },
        { id: "t-general", clubId: id, authorId: "lead", title: "Hello" },
      ]);
    expect((await post(`/reads/${id}/hand-over`, "lead", { userId: "cy" })).status).toBe(422);
    expect((await post(`/reads/${id}/hand-over`, "lead", { userId: "lead" })).status).toBe(422);
    expect((await post(`/reads/${id}/hand-over`, "ann", { userId: "ann" })).status).toBe(403);
    const handed = await post<Read>(`/reads/${id}/hand-over`, "lead", { userId: "ann" });
    expect(handed.body.read.leader?.id).toBe("ann");
    expect((await seatOf(id, "ann"))?.role).toBe("owner");
    expect((await seatOf(id, "lead"))?.role).toBe("moderator");
    const threads = await db().select().from(schema.clubThreads);
    expect(Object.fromEntries(threads.map((t) => [t.id, t.authorId]))).toEqual({
      "t-chapter": "ann",
      "t-general": "lead",
    });
    const [told] = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.type, "club_ownership"));
    expect(told.userId).toBe("ann");
    expect((await post(`/reads/${id}/finish`, "lead")).status).toBe(403);
  });

  it("a read with a price goes only to someone who can be paid; a read of your own release to no one", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "ann");
    await setRead(id, { priceCents: 650, currency: "usd", priceKind: "once" });
    expect((await post(`/reads/${id}/hand-over`, "lead", { userId: "ann" })).body.code).toBe(
      "payouts_required",
    );
    await seedChapters("rel", 1, { slug: "r_rel", sourceType: "release", addedBy: "lead" });
    const own = await seedRead("lead", "rel", [-1]);
    await post(`/reads/${own}/join`, "ann");
    expect((await post(`/reads/${own}/hand-over`, "lead", { userId: "ann" })).status).toBe(409);
  });

  it("the next read: a draft that invites every seat, who see it once it is published and join without asking", async () => {
    const id = await seedRead("lead", "book", [-1], {
      visibility: "private",
      memberApproval: true,
    });
    await setSeat(id, "ann", { status: "active", joinedAt: new Date() });
    await setSeat(id, "bob", { status: "left" });
    const next = await post<Read>(`/reads/${id}/next`, "lead", { title: "Next", bookId: "book" });
    expect(next.status).toBe(201);
    const nextId = next.body.read.id;
    expect(next.body.read).toMatchObject({
      state: "draft",
      visibility: "private",
      memberApproval: true,
    });
    expect(await seatStatus(nextId, "ann")).toBe("invited");
    expect(await seatOf(nextId, "bob")).toBeUndefined();
    const mine = async () =>
      (await api<{ reads: W.MyReadCard[] }>("/reads/mine", { user: "ann" })).body.reads.map(
        (r) => r.id,
      );
    expect(await mine()).toEqual([id]);
    expect((await readPage(nextId, "ann")).status).toBe(404);
    expect((await post(`/reads/${nextId}/join`, "ann")).status).toBe(404);

    await api(`/reads/${nextId}/schedule`, {
      method: "PUT",
      user: "lead",
      body: { chapters: [{ chapterId: "book-1", opensAt: null }] },
    });
    await post(`/reads/${nextId}/publish`, "lead");
    expect((await mine()).sort()).toEqual([id, nextId].sort());
    expect(((await readPage(nextId, "ann")).body as W.ReadPublicPage).seat?.status).toBe("invited");
    // The invitation is the leader's approval and the link at once.
    expect((await post<W.JoinResult>(`/reads/${nextId}/join`, "ann")).body.seat.status).toBe(
      "active",
    );
    // Declining an invitation is leaving it.
    await setSeat(nextId, "cy", { status: "invited" });
    expect((await leaveRead(nextId, "cy")).status).toBe(200);
    expect(await seatStatus(nextId, "cy")).toBe("left");
  });

  it("deleting the leader's account hands each read to someone, with everything the leader started in it", async () => {
    const id = await seedRead("lead", "book", [-1]);
    const draft = await seedRead("lead", "book", [1], {}, false);
    const alone = await seedRead("lead", "book", [-1]);
    for (const who of ["co", "ann"]) await post(`/reads/${id}/join`, who);
    await post(`/reads/${id}/seats/co/role`, "lead", { role: "moderator" });
    await db()
      .insert(schema.clubThreads)
      .values({ id: "t", clubId: id, authorId: "lead", title: "Hello" });
    await db().insert(schema.clubPosts).values({ threadId: "t", authorId: "ann", content: "Hi." });

    const { body } = await api<{ clubs: W.ClubHandover[] }>("/account/clubs", { user: "lead" });
    const of = (readId: string) => body.clubs.find((r) => r.clubId === readId);
    expect(of(id)).toMatchObject({ outcome: "hand_over", suggested: "co", refundCents: 0 });
    expect(of(id)?.candidates.map((c) => c.userId)).toEqual(["co", "ann"]);
    expect(of(draft)).toMatchObject({ outcome: "cancel", candidates: [] });
    expect(of(alone)).toMatchObject({ outcome: "cancel", candidates: [] });
    // A finished read of the leader's own release is kept as it is, with or without anyone else in it.
    await db()
      .update(schema.books)
      .set({ sourceType: "release", addedBy: "lead" })
      .where(eq(schema.books.id, "book"));
    await setRead(alone, { finishedAt: new Date() });
    const own = await api<{ clubs: W.ClubHandover[] }>("/account/clubs", { user: "lead" });
    expect(own.body.clubs.find((r) => r.clubId === alone)).toMatchObject({ outcome: "keep" });
    await db()
      .update(schema.books)
      .set({ sourceType: "catalog", addedBy: null })
      .where(eq(schema.books.id, "book"));

    const del = (successors: Record<string, string | null>) =>
      api("/account", { method: "DELETE", user: "lead", body: { successors } });
    expect((await del({ [id]: "cy" })).status).toBe(422); // no seat: refused, nothing deleted
    expect((await del({ nope: "ann" })).status).toBe(422);
    expect(await seatOf(id, "lead")).toBeDefined();
    expect((await del({ [id]: "ann" })).status).toBe(204);

    const [read] = await db().select().from(schema.clubs);
    expect(read).toMatchObject({ id, creatorId: "ann" }); // the other two went with the account
    expect((await seatOf(id, "ann"))?.role).toBe("owner");
    expect(await seatOf(id, "lead")).toBeUndefined();
    const [thread] = await db().select().from(schema.clubThreads);
    expect(thread.authorId).toBe("ann");
    expect(await db().select().from(schema.clubPosts)).toHaveLength(1); // ann's reply survives
  });
});
