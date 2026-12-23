import { getTableColumns, type Column } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import { D1_MAX_BOUND_PARAMS, insertChunks } from "../src/db";
import { clubMembers, notifications } from "../src/schema";

const db = drizzle({} as D1Database);
const valueOf = (c: Column) =>
  c.dataType.includes("date") ? new Date() : c.dataType.includes("boolean") ? true : "x";
const whole = (table: SQLiteTable) =>
  Object.fromEntries(Object.entries(getTableColumns(table)).map(([k, c]) => [k, valueOf(c)]));

// D1 refuses a statement with more than 100 bound parameters. A broadcast once inserted 200 notification rows at a time and
// failed past about 14 readers.
describe("insertChunks", () => {
  it.each([
    ["every column of a wide row", notifications, whole(notifications), false],
    [
      "a row that leaves most columns out",
      notifications,
      { userId: "u", type: "x", title: "t" },
      false,
    ],
    ["an upsert, whose own values are bound too", clubMembers, whole(clubMembers), true],
  ])("fits D1's bound parameters for %s, and fills them", (_name, table, row, upsert) => {
    const queries = insertChunks(
      Array.from({ length: 200 }, () => row),
      (rows) => {
        const insert = db.insert(table).values(rows as never);
        return upsert
          ? insert.onConflictDoUpdate({
              target: [clubMembers.clubId, clubMembers.userId],
              set: { status: "active", role: "member" } as never,
            })
          : insert;
      },
    );
    const sizes = queries.map((q) => q.toSQL().params.length);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS);
    expect(sizes[0]).toBeGreaterThan(D1_MAX_BOUND_PARAMS / 2);
  });

  it("writes nothing for no rows", () => {
    expect(insertChunks([], () => db.insert(notifications).values([]))).toEqual([]);
  });
});
