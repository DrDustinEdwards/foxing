import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedUser, testApi, db, wipe } from "./test-api";

const api = testApi();
const call = (
  path: string,
  user: string,
  req?: Omit<NonNullable<Parameters<typeof callApi>[2]>, "user">,
) => callApi(api, path, { ...req, user });

describe("settings username change", () => {
  beforeEach(async () => {
    await wipe();
    await seedUser("taken");
    await seedUser("mover");
  });

  it("reports availability, treating your own name as free", async () => {
    const takenRes = await call("/me/username-available?username=taken", "mover");
    expect(await takenRes.json()).toEqual({ available: false });
    const freeRes = await call("/me/username-available?username=brandnew", "mover");
    expect(await freeRes.json()).toEqual({ available: true });
    const ownRes = await call("/me/username-available?username=mover", "mover");
    expect(await ownRes.json()).toEqual({ available: true });
  });

  it("changes the username, rejecting one already taken", async () => {
    const conflict = await call("/me/username", "mover", {
      method: "PATCH",
      body: { username: "taken" },
    });
    expect(conflict.status).toBe(409);
    // One name whatever its capitals, though every write here is in lower case.
    await db()
      .update(schema.profiles)
      .set({ username: "Taken" })
      .where(eq(schema.profiles.id, "taken"));
    const cased = await call("/me/username", "mover", {
      method: "PATCH",
      body: { username: "taken" },
    });
    expect(cased.status).toBe(409);
    const ok = await call("/me/username", "mover", {
      method: "PATCH",
      body: { username: "moved" },
    });
    expect(ok.status).toBe(200);
    const [row] = await db()
      .select({ username: schema.profiles.username })
      .from(schema.profiles)
      .where(eq(schema.profiles.id, "mover"));
    expect(row?.username).toBe("moved");
  });
});
