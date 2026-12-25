// D1 binds at most 100 parameters in a statement. These lists and rows come from outside the statement, so each is asked for with
// more than one statement holds.
import { clubsRepo, companionRepo, schema } from "@foxing/core";
import { beforeEach, expect, it } from "vitest";
import { db, seedBook, seedUser, wipe } from "./test-api";

beforeEach(wipe);

const many = (n: number) => Array.from({ length: n }, (_, i) => `id-${i}`);

it("takes a list of more than 100 ids in one read", async () => {
  await seedUser("lead");
  await seedBook("b1");
  await db()
    .insert(schema.clubs)
    .values({ id: "club", name: "Club", creatorId: "lead", publishedAt: new Date() });
  expect(await clubsRepo.bookClubIds(db(), [...many(150), "club"])).toEqual(new Set(["club"]));
  expect(await companionRepo.findBooksNeedingFactCheck(db(), 10, many(150))).toEqual([]);
});

it("makes more meetings than one insert holds", async () => {
  await seedUser("lead");
  await db().insert(schema.clubs).values({ id: "club", name: "Club", creatorId: "lead" });
  const rows = many(12).map((title, i) => ({ title, meetingDate: new Date(2027, 0, i + 1) }));
  const made = await clubsRepo.createMeetings(db(), "club", "lead", rows);
  expect(made.map((m) => m.title)).toEqual(rows.map((r) => r.title));
});
