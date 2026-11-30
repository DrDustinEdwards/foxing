import { env } from "cloudflare:test";
import { changeBookStatus, createDb, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { seedBook, seedUser } from "./test-api";

const db = () => createDb(env.DB);
const throughs = () =>
  db().select().from(schema.readThroughs).orderBy(schema.readThroughs.startedAt);

describe("read-throughs", () => {
  it("keeps the first finish date when a book is read again", async () => {
    await seedUser("rt1");
    await seedBook("rt-book");
    const actor = { userId: "rt1" };

    await changeBookStatus(db(), actor, "rt-book", "reading");
    await changeBookStatus(db(), actor, "rt-book", "finished");
    const [first] = await throughs();
    await changeBookStatus(db(), actor, "rt-book", "reading");
    await changeBookStatus(db(), actor, "rt-book", "finished");

    const rows = await throughs();
    expect(rows).toHaveLength(2);
    expect(rows[0].finishedAt).toEqual(first.finishedAt);
    expect(rows.every((r) => r.finishedAt && r.finishedAt >= r.startedAt)).toBe(true);
  });

  it("rejects a finish before its start", async () => {
    await seedUser("rt2");
    await seedBook("rt-book2");
    await expect(
      db()
        .insert(schema.readThroughs)
        .values({
          userId: "rt2",
          bookId: "rt-book2",
          startedAt: new Date(2000),
          finishedAt: new Date(1000),
        }),
    ).rejects.toThrow();
    expect(
      await db().select().from(schema.readThroughs).where(eq(schema.readThroughs.userId, "rt2")),
    ).toHaveLength(0);
  });
});
