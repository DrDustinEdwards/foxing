import { globSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { is } from "drizzle-orm";
import { getTableConfig, SQLiteSyncDialect, SQLiteTable } from "drizzle-orm/sqlite-core";
import { expect, it } from "vitest";
import * as schema from "../src/schema";

const dialect = new SQLiteSyncDialect();

// The migrations are written by hand, so this is what finds a schema change with no migration. A column only the database
// has is fine: a retired one stays until a contract migration drops it.
it("finds every column, key, and index of the schema in what the migrations create", () => {
  const db = new DatabaseSync(":memory:");
  const files = globSync(`${import.meta.dirname}/../migrations/*.sql`).sort();
  for (const file of files) db.exec(readFileSync(file, "utf8"));
  const rows = (sql: string) => db.prepare(sql).all() as Record<string, string | number>[];

  const tables = Object.values(schema).filter((t) => is(t, SQLiteTable));
  expect(tables.length).toBeGreaterThan(50);
  for (const table of tables) {
    const { name, columns, indexes, primaryKeys } = getTableConfig(table);
    const composite = primaryKeys[0]?.columns.map((c) => c.name) ?? [];
    const declared = [
      ...columns.map((c) => {
        const pk = c.primary || composite.includes(c.name);
        return `${c.name} ${c.getSQLType()}${c.notNull || pk ? " not null" : ""}${pk ? " pk" : ""}`;
      }),
      ...columns.filter((c) => c.isUnique).map((c) => `unique ${c.uniqueName} (${c.name})`),
      ...indexes.map(({ config }) => {
        // An index names a column it sorts its own way ("title COLLATE NOCASE") as that column, and an expression as null.
        const on = config.columns.map((c) =>
          "name" in c ? c.name : dialect.sqlToQuery(c).sql.match(/^(\w+) COLLATE/)?.[1],
        );
        return `${config.unique ? "unique" : "index"} ${config.name} (${on})`;
      }),
    ];
    const created = new Set([
      ...rows(`PRAGMA table_info(${name})`).map(
        (c) =>
          `${c.name} ${String(c.type).toLowerCase()}${c.notnull || c.pk ? " not null" : ""}${c.pk ? " pk" : ""}`,
      ),
      ...rows(`PRAGMA index_list(${name})`)
        .filter((i) => i.origin === "c")
        .map((i) => {
          const on = rows(`PRAGMA index_info(${i.name})`).map((c) => c.name);
          return `${i.unique ? "unique" : "index"} ${i.name} (${on})`;
        }),
    ]);
    expect
      .soft(
        declared.filter((d) => !created.has(d)),
        name,
      )
      .toEqual([]);
  }
});

it("0069 keeps the newest of a period's goals and every other goal", () => {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });
  const files = globSync(`${import.meta.dirname}/../migrations/*.sql`).sort();
  const at = files.findIndex((f) => f.endsWith("0069_one_goal_a_period.sql"));
  for (const file of files.slice(0, at)) db.exec(readFileSync(file, "utf8"));
  const add = db.prepare(
    "INSERT INTO reading_goals (id, user_id, type, target, period_type, year, month, created_at) VALUES (?, ?, 'books', 1, ?, 2026, ?, ?)",
  );
  add.run("old", "a", "year", null, 1);
  add.run("new", "a", "year", null, 3);
  add.run("middle", "a", "year", null, 2);
  add.run("tie-first", "a", "month", 3, 1);
  add.run("tie-last", "a", "month", 3, 1);
  add.run("april", "a", "month", 4, 1);
  add.run("other-reader", "b", "year", null, 1);
  db.exec(readFileSync(files[at]!, "utf8"));
  const left = db.prepare("SELECT id FROM reading_goals ORDER BY id").all();
  expect(left.map((r) => r.id)).toEqual(["april", "new", "other-reader", "tie-last"]);
});
