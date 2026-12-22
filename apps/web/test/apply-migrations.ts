import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll } from "vitest";
import { addPendingColumns } from "./pending-columns";

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await addPendingColumns(env.DB);
});
