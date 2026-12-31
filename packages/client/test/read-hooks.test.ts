import type { ReadPerson } from "@foxing/types";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { useAnswers } from "../src/book-clubs";
import { keys } from "../src/keys";
import { type LeaderPage, useLeadPeople, useScheduleDraft } from "../src/lead";
import { MONEY_OPEN } from "../src/not-open";
import { useSaveNote } from "../src/reader";
import {
  useCreateRead,
  useDeleteRead,
  usePauseRead,
  usePublishRead,
  useSetSchedule,
} from "../src/reads";
import { renderHook, renderHookInApp } from "./render-hook";

const due = { cents: 500, inApp: false };
const moved = { chapters: [{ chapterId: "moved" }] };
const api = {
  get: async () => due,
  post: async () => moved,
  put: async () => moved,
  delete: async () => ({ ok: true }),
};

/** A hook under the app's own provider: the write it hands back runs against `queryClient`. */
function hook<T>(use: () => T) {
  const { queryClient, now } = renderHookInApp(use, api);
  return { queryClient, write: now };
}

const LISTS = [keys.readsIndex, keys.accountClubs];

describe("the reads hooks", () => {
  it("making, publishing and deleting a read reread the account hand-over list as well as the reads", async () => {
    const writes = [
      () => hook(useCreateRead),
      () => hook(usePublishRead),
      () => hook(useDeleteRead),
    ] as const;
    for (const make of writes) {
      const { queryClient, write } = make();
      for (const key of LISTS) queryClient.setQueryData(key, { seeded: true });
      await act(async () => {
        await write.run({ readId: "r1", title: "A read", timezone: "UTC" } as never);
      });
      for (const key of LISTS) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });

  it("a pause and a new schedule read the page again and write nothing of their answer into it", async () => {
    const key = keys.readPage("r1");
    const page = { view: "seat", chapters: [{ chapterId: "mine" }] };
    const pause = hook(usePauseRead);
    pause.queryClient.setQueryData(key, page);
    await act(async () => {
      await pause.write.run({ readId: "r1", days: 7 });
    });
    expect(pause.queryClient.getQueryData(key)).toBe(page);
    expect(pause.queryClient.getQueryState(key)?.isInvalidated).toBe(true);

    const schedule = hook(useSetSchedule);
    schedule.queryClient.setQueryData(key, page);
    await act(async () => {
      await schedule.write.run({ readId: "r1", chapterIds: ["c1"] });
    });
    expect(schedule.queryClient.getQueryData(key)).toBe(page);
    expect(schedule.queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });
});

const NOW = 1_000_000;
const leaderPage = (read: object, chapters: object[] = []) =>
  ({
    read: { id: "r1", ...read },
    chapters,
    leading: { waiting: 0, chapters: [] },
  }) as never as LeaderPage;
const person = (userId: string, role: string, leading: object = {}) =>
  ({
    userId,
    role,
    leading: { status: "active", mutedUntil: null, ...leading },
  }) as never as ReadPerson;

describe("what a leader may do to a person", () => {
  const labels = (isLeader: boolean, p: ReadPerson) =>
    hook(() =>
      useLeadPeople({ page: leaderPage({}), isLeader, viewerId: "me", now: NOW, ask() {} }),
    )
      .write.actions(p)
      .map((a) => a.label);

  it("the leader names co-leaders and hands over; a co-leader only mutes and removes readers", () => {
    const reader = person("u1", "member");
    expect(labels(true, reader)).toEqual([
      "Make co-leader",
      // Offered once paid reads are open (NOT_OPEN).
      ...(MONEY_OPEN ? ["Show the earnings"] : []),
      "Hand over the read",
      "Mute for a week",
      "Remove",
    ]);
    expect(labels(false, reader)).toEqual(["Mute for a week", "Remove"]);
    expect(labels(true, person("u2", "moderator"))[0]).toBe("Make a reader");
  });

  it("nobody acts on the leader, on themselves, or as a co-leader on another co-leader", () => {
    expect(labels(false, person("u1", "owner"))).toEqual([]);
    expect(labels(true, person("me", "member"))).toEqual([]);
    expect(labels(false, person("u2", "moderator"))).toEqual([]);
  });

  it("a person asking is let in or declined, a removed one is let back, and a mute that has run out is over", () => {
    expect(labels(false, person("u1", "member", { status: "requested" }))).toEqual([
      "Let in",
      "Decline",
    ]);
    expect(labels(false, person("u1", "member", { status: "banned" }))).toEqual(["Lift the ban"]);
    expect(labels(false, person("u1", "member", { mutedUntil: NOW + 1 }))[0]).toBe("Unmute");
    expect(labels(false, person("u1", "member", { mutedUntil: NOW - 1 }))[0]).toBe(
      "Mute for a week",
    );
  });

  it("removing and handing over go to the screen's own question, with what the button gave and what is owed", async () => {
    const asked: unknown[] = [];
    const { write } = hook(() =>
      useLeadPeople<string>({
        page: leaderPage({}),
        isLeader: true,
        viewerId: "me",
        now: NOW,
        ask: (act, p, at, owed) => asked.push([act, p.userId, at, owed]),
      }),
    );
    await act(async () => {
      for (const a of write.actions(person("u1", "member")))
        if (a.label === "Remove" || a.label === "Hand over the read") a.run("button");
      await expect.poll(() => asked).toHaveLength(2);
    });
    expect(asked).toEqual([
      ["handOver", "u1", "button", null],
      ["remove", "u1", "button", due],
    ]);
  });
});

describe("the schedule a leader edits", () => {
  const draft = (read: object, chapters: object[]) =>
    hook(() =>
      useScheduleDraft({
        page: leaderPage(read, chapters),
        bookId: "b1",
        now: NOW,
        toText: (at) => (at === null ? "" : String(at)),
        fromText: (text) => (text ? Number(text) : null),
        dateProblem: "Not a date.",
      }),
    ).write;
  const chapters = [
    { chapterId: "c1", title: "One", opensAt: NOW - 1 },
    { chapterId: "c2", title: "Two", opensAt: NOW + 1 },
    { chapterId: "c3", title: "Three", opensAt: null },
  ];

  it("a chapter has opened once the read is published and its date has passed", () => {
    expect(draft({ publishedAt: 1 }, chapters).rows.map((r) => r.opened)).toEqual([
      true,
      false,
      false,
    ]);
    expect(draft({ publishedAt: null }, chapters).rows.map((r) => r.opened)).toEqual([
      false,
      false,
      false,
    ]);
    expect(draft({ publishedAt: 1, selfPaced: true }, chapters).rows.every((r) => r.opened)).toBe(
      true,
    );
  });

  it("counts the chapters with no date, and none in a self-paced read", () => {
    const dated = draft({}, chapters);
    expect(dated.rows.map((r) => r.at)).toEqual([String(NOW - 1), String(NOW + 1), ""]);
    expect(dated.undated).toBe(1);
    expect(draft({ selfPaced: true }, chapters).undated).toBe(0);
  });

  it("is over once the read is finished or called off", () => {
    expect(draft({ finishedAt: 5 }, chapters).over).toBe(true);
    expect(draft({ cancelledAt: 5 }, chapters).over).toBe(true); // codespell:ignore
    expect(draft({}, chapters).over).toBe(false);
  });
});

describe("saving a note again", () => {
  it("sends on what changed since an answer that got lost", async () => {
    const stored = { note: { body: "first words", color: "amber" } };
    const patched: unknown[] = [];
    const { now } = renderHookInApp(useSaveNote, {
      post: async () => stored,
      patch: async (_path: string, body: unknown) => (patched.push(body), stored),
    });
    const note = { id: "n1", type: "note", bookId: "b", color: "amber" } as const;
    await act(async () => {
      await now.run({ ...note, body: "first words" });
    });
    expect(patched).toEqual([]);
    await act(async () => {
      await now.run({ ...note, body: "second thoughts" });
    });
    expect(patched).toEqual([{ body: "second thoughts", color: "amber" }]);
  });
});

describe("what was entered for the joining asks", () => {
  it("stays with its own question, and goes when the words it was given to change", () => {
    let data = { rules: "Be kind.", questions: ["Why?", "Why?"] };
    const hook = renderHook(() => useAnswers({ data }));
    act(() => hook.now.setAgree(true));
    act(() => hook.now.answer(0, "one"));
    act(() => hook.now.answer(1, "two"));
    expect(hook.now.answers).toEqual(["one", "two"]);
    data = { rules: "Be quiet.", questions: ["Why?", "Who?"] };
    hook.rerender();
    expect(hook.now.input).toMatchObject({ answers: ["one", ""], agreeRules: false });
  });
});
