import type * as W from "@foxing/types";
import { schema } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { api, freshReads, leaveRead, post, readPage, seedRead } from "./reads-seed";
import { db } from "./test-api";

beforeEach(freshReads);

describe("what a read shows", () => {
  it("without a seat: the card, chapter titles and dates, and nothing of its talk or people", async () => {
    const id = await seedRead("lead", "book", [-1, 1]);
    await db().insert(schema.clubThreads).values({ clubId: id, authorId: "lead", title: "Hello" });
    for (const viewer of [undefined, "ann"]) {
      const { body } = await readPage(id, viewer);
      expect(body.view).toBe("public");
      expect(Object.keys(body).sort()).toEqual(
        ["buys", "chapters", "isClub", "memberApproval", "read", "seat", "view"].sort(),
      );
      expect(JSON.stringify(body)).not.toContain("Hello");
    }
    expect((await api(`/reads/${id}/people`, { user: "ann" })).body.code).toBe("seat_required");
    expect((await api(`/reads/${id}/people`)).status).toBe(401);
  });

  it("with a seat: chapters with the gate's answers, talk, and the leaders' part for leaders only", async () => {
    const id = await seedRead("lead", "book", [-1, 1]);
    await post(`/reads/${id}/join`, "ann");
    const seen = (await readPage(id, "ann")).body as W.ReadSeatPage;
    expect(seen.view).toBe("seat");
    expect(seen.leading).toBeNull();
    expect(seen.seat).toMatchObject({ role: "member", status: "active", shareEmail: false });
    // A classic's text is public; the schedule holds back the guidance and the talk.
    expect(seen.chapters.map((c) => c.gate)).toEqual([
      { text: true, guidance: true, group: false, write: true },
      { text: true, guidance: false, group: false, write: false },
    ]);
    const led = (await readPage(id, "lead")).body as W.ReadSeatPage;
    expect(led.leading).toMatchObject({ waiting: 0, openReports: 0 });
    expect(led.leading?.joinCode).toMatch(/^[A-Z0-9]{10}$/);
    expect(led.chapters[1].gate).toEqual({ text: true, guidance: true, group: true, write: true });
  });

  it("finishing or revealing a chapter opens the group's talk for it, and counts for the leaders", async () => {
    const id = await seedRead("lead", "book", [-1, -1]);
    await post(`/reads/${id}/join`, "ann");
    await db()
      .insert(schema.readThroughs)
      .values({ id: "trip", userId: "ann", bookId: "book", startedAt: new Date() });
    const record = { readThroughId: "trip", userId: "ann", bookId: "book", source: "done" };
    await db()
      .insert(schema.readerChapters)
      .values([
        { ...record, chapterId: "book-1", finishedAt: new Date() },
        { ...record, chapterId: "book-2", revealedAt: new Date() },
      ]);
    const seen = (await readPage(id, "ann")).body as W.ReadSeatPage;
    expect(seen.chapters.map((c) => c.gate.group)).toEqual([true, true]);
    expect(seen.streak).toBe(1);
    const led = (await readPage(id, "lead")).body as W.ReadSeatPage;
    expect(led.leading?.chapters.map((c) => c.finishedCount)).toEqual([1, 0]); // revealed is not finished
  });

  it("a link-only read is not found without its code, and joined by code or invitation only", async () => {
    const id = await seedRead("lead", "book", [-1], { visibility: "private" });
    const code = ((await readPage(id, "lead")).body as W.ReadSeatPage).leading?.joinCode ?? "";
    expect((await readPage(id, "ann")).status).toBe(404);
    expect((await readPage(id)).status).toBe(404);
    expect((await readPage(id, "ann", "WRONG")).status).toBe(404);
    expect((await readPage(id, undefined, code)).body.view).toBe("public");
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(404);
    expect((await api<W.ReadsPage>("/reads")).body.reads).toHaveLength(0);

    const preview = await api<W.JoinPreview>(`/join/${code}`);
    expect(preview.body.read).toMatchObject({ id, seatsTaken: 1, canJoin: true });
    expect(preview.body.chapters).toEqual([
      { chapterId: "book-1", title: "Chapter 1", opensAt: expect.any(Number) },
    ]);
    const joined = await post<W.JoinResult>(`/join/${code}`, "ann");
    expect(joined.status).toBe(201);
    expect(joined.body).toMatchObject({ read: { id }, seat: { status: "active", readId: id } });
    expect((await api(`/join/NOPE`)).status).toBe(404);

    // A new code ends the old link; only the leader makes one.
    await post(`/reads/${id}/seats/ann/role`, "lead", { role: "moderator" });
    expect((await post(`/reads/${id}/invite-code`, "ann")).status).toBe(403);
    const rotated = await post<{ joinCode: string }>(`/reads/${id}/invite-code`, "lead");
    expect(rotated.body.joinCode).not.toBe(code);
    expect((await post(`/join/${code}`, "bob")).status).toBe(404);
  });

  it("/reads/mine holds every seat that is not over, with its status", async () => {
    const id = await seedRead("lead", "book", [-1], { memberApproval: true });
    await post(`/reads/${id}/join`, "ann");
    const mine = async (user: string) =>
      (await api<{ reads: W.MyReadCard[] }>("/reads/mine", { user })).body.reads.map((r) => r.seat);
    expect(await mine("ann")).toEqual([{ role: "member", status: "requested" }]);
    expect(await mine("lead")).toEqual([{ role: "owner", status: "active" }]);
    await leaveRead(id, "ann");
    expect(await mine("ann")).toEqual([]);
  });
});
