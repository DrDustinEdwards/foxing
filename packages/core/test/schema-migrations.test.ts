import { globSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { is } from "drizzle-orm";
import { getTableConfig, SQLiteSyncDialect, SQLiteTable } from "drizzle-orm/sqlite-core";
import { expect, it } from "vitest";
import * as schema from "../src/schema";

const dialect = new SQLiteSyncDialect();

// The migrations are written by hand, so this is what finds a schema change with no migration. A column only the database
// has is fine: a retired one stays until a contract migration drops it.
it("finds every column, key, index, and foreign key of the schema in what the migrations create", () => {
  const db = new DatabaseSync(":memory:");
  const files = globSync(`${import.meta.dirname}/../migrations/*.sql`).sort();
  for (const file of files) db.exec(readFileSync(file, "utf8"));
  const rows = (sql: string) => db.prepare(sql).all() as Record<string, string | number>[];

  const tables = Object.values(schema).filter((t) => is(t, SQLiteTable));
  expect(tables.length).toBeGreaterThan(50);
  for (const table of tables) {
    const { name, columns, indexes, primaryKeys, foreignKeys } = getTableConfig(table);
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
        return `${config.unique ? "unique" : "index"} ${config.name} (${on})${config.where ? " partial" : ""}`;
      }),
      ...foreignKeys.map((fk) => {
        const { columns: from, foreignTable, foreignColumns } = fk.reference();
        return `fk ${from.map((c) => c.name)} -> ${getTableConfig(foreignTable).name} (${foreignColumns.map((c) => c.name)}) ${fk.onDelete ?? "no action"}`;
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
          return `${i.unique ? "unique" : "index"} ${i.name} (${on})${i.partial ? " partial" : ""}`;
        }),
      ...rows(`PRAGMA foreign_key_list(${name})`).map(
        (f) => `fk ${f.from} -> ${f.table} (${f.to}) ${String(f.on_delete).toLowerCase()}`,
      ),
    ]);
    expect
      .soft(
        declared.filter((d) => !created.has(d)),
        name,
      )
      .toEqual([]);
  }
});
