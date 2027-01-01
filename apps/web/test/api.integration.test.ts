import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedAuthUser, seedUser, testApi, db, wipe } from "./test-api";

const api = testApi();

describe("profiles API (web -> api -> core -> D1)", () => {
  beforeEach(wipe);

  it("returns 401 for GET /me without a session", async () => {
    const res = await callApi(api, "/me");
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("unauthorized");
  });

  it("answers an unknown path as a problem, and saves nothing for a person with no profile yet", async () => {
    const missing = await callApi(api, "/no-such-route");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-type")).toContain("application/problem+json");
    await seedAuthUser("u_new");
    for (const [method, path] of [
      ["PATCH", "/me/notification-prefs"],
      ["POST", "/me/share-consent"],
    ])
      expect((await callApi(api, path, { method, user: "u_new", body: {} })).status).toBe(404);
  });

  it("round-trips a profile through core to D1", async () => {
    await seedUser("u_round", "free", { username: "roundtrip" });

    const res = await callApi(api, "/me", { user: "u_round" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { profile: { username: string } };
    expect(body.profile.username).toBe("roundtrip");
  });

  it("takes no picture as an address: a profile, a read, a club and a list keep none a request names", async () => {
    await seedUser("u_pic");
    const picture = "https://elsewhere.example/pixel.png";
    const send = (method: string, path: string, body: unknown) =>
      callApi(api, path, { method, user: "u_pic", body });
    expect(
      (await send("PATCH", "/me", { bio: "Hello.", avatarUrl: picture, backdropUrl: picture }))
        .status,
    ).toBe(200);
    expect(
      (await send("POST", "/reads", { title: "A read", timezone: "UTC", coverUrl: picture }))
        .status,
    ).toBe(201);
    expect((await send("POST", "/clubs", { name: "A club", coverUrl: picture })).status).toBe(201);
    expect((await send("POST", "/lists", { title: "A list", coverUrl: picture })).status).toBe(201);
    const d = db();
    expect(await d.select().from(schema.profiles)).toMatchObject([
      { bio: "Hello.", avatarUrl: null, backdropUrl: null },
    ]);
    expect((await d.select().from(schema.clubs)).map((c) => c.coverUrl)).toEqual([null, null]);
    expect((await d.select().from(schema.readingLists)).map((l) => l.coverUrl)).toEqual([null]);
  });

  it("onboards a user (201) and rejects a duplicate username (409)", async () => {
    await seedAuthUser("u_ob");
    const res = await callApi(api, "/me/onboard", {
      method: "POST",
      user: "u_ob",
      body: { username: "onboarded" },
    });
    expect(res.status).toBe(201);

    await seedAuthUser("u_dup");
    const dup = await callApi(api, "/me/onboard", {
      method: "POST",
      user: "u_dup",
      body: { username: "onboarded" },
    });
    expect(dup.status).toBe(409);
  });

  it("persists visibility prefs through PATCH /me/visibility", async () => {
    await seedUser("u_vis", "free", { username: "visuser" });

    const res = await callApi(api, "/me/visibility", {
      method: "PATCH",
      user: "u_vis",
      body: {
        profile: "private",
        progress: "public",
        defaultAnnotation: "friends",
      },
    });
    expect(res.status).toBe(200);

    const [row] = await db()
      .select({ visibility: schema.profiles.visibility })
      .from(schema.profiles)
      .where(eq(schema.profiles.id, "u_vis"));
    expect(row.visibility).toEqual({
      profile: "private",
      progress: "public",
      defaultAnnotation: "friends",
    });

    // One switch changed elsewhere is not put back by a change to another.
    await callApi(api, "/me/visibility", {
      method: "PATCH",
      user: "u_vis",
      body: { progress: "private" },
    });
    const [merged] = await db()
      .select({ visibility: schema.profiles.visibility })
      .from(schema.profiles)
      .where(eq(schema.profiles.id, "u_vis"));
    expect(merged.visibility).toEqual({
      profile: "private",
      progress: "private",
      defaultAnnotation: "friends",
    });
  });

  it("rejects an invalid visibility value", async () => {
    await seedUser("u_vis2", "free", { username: "visuser2" });

    const res = await callApi(api, "/me/visibility", {
      method: "PATCH",
      user: "u_vis2",
      body: { profile: "everyone" },
    });
    expect(res.status).toBe(422);
  });
});
