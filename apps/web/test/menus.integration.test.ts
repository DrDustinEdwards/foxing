import { env } from "cloudflare:test";
import { clubsRepo, createDb, libraryRepo, profilesRepo, schema, views } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { seedUser } from "./test-api";

// The nav menus federate people + clubs into the command palette and show a live
// "N words to master" count in the account menu. These drive the core reads directly
// against D1 (the same reads the /api/v1/search/suggest endpoint and the root nav loader
// call). The visible menu behavior is covered by the Playwright authed nav spec.

const db = () => createDb(env.DB);

describe("command-palette federated search (public only)", () => {
  beforeEach(async () => {
    await db().delete(schema.clubs);
    await db().delete(schema.vocabulary);
    await db().delete(schema.profiles);
    await db().delete(schema.user);
    await seedUser("marlowe", "free", { displayName: "Marlowe Reads" });
    await seedUser("marlowe_private", "free", {
      displayName: "Marlowe Hidden",
      visibility: { profile: "private" },
    });
    await seedUser("clubowner");
  });

  it("finds public people by name and hides private profiles", async () => {
    const hits = await profilesRepo.searchProfiles(db(), "marlowe", 10);
    const usernames = hits.map((h) => h.username);
    expect(usernames).toContain("marlowe");
    expect(usernames).not.toContain("marlowe_private");
  });

  it("gives a private profile's id, which a report or a block names, and nothing they read", async () => {
    expect(await views.profilePage(db(), "marlowe_private", "marlowe")).toEqual({
      isPrivate: true,
      profile: {
        id: "marlowe_private",
        username: "marlowe_private",
        displayName: "Marlowe Hidden",
        avatarUrl: null,
      },
    });
  });

  it("finds public clubs and hides private ones and drafts", async () => {
    const club = { creatorId: "clubowner", createdAt: new Date(), updatedAt: new Date() };
    await db()
      .insert(schema.clubs)
      .values([
        {
          ...club,
          id: "c1",
          name: "Gothic Readers",
          slug: "gothic-readers",
          publishedAt: new Date(),
        },
        {
          ...club,
          id: "c2",
          name: "Gothic Secret Society",
          slug: "gothic-secret",
          visibility: "private",
          publishedAt: new Date(),
        },
        { ...club, id: "c3", name: "Gothic Draft", slug: "gothic-draft" },
      ]);

    const hits = await clubsRepo.searchClubs(db(), "gothic", 10);
    const slugs = hits.map((h) => h.slug);
    expect(slugs).toContain("gothic-readers");
    // A club has its own page, a read another.
    expect(hits[0].kind).toBe("club");
    expect(slugs).not.toContain("gothic-secret");
    expect(slugs).not.toContain("gothic-draft");
  });

  it("returns nothing for a one-character query", async () => {
    expect(await profilesRepo.searchProfiles(db(), "m", 10)).toEqual([]);
    expect(await clubsRepo.searchClubs(db(), "g", 10)).toEqual([]);
  });
});

describe("account-menu vocabulary count", () => {
  beforeEach(async () => {
    await db().delete(schema.vocabulary);
    await db().delete(schema.profiles);
    await db().delete(schema.user);
    await seedUser("learner");
  });

  it("counts only words not yet mastered", async () => {
    const base = {
      userId: "learner",
      definition: "d",
      lookedUpAt: new Date(),
      createdAt: new Date(),
    };
    await db()
      .insert(schema.vocabulary)
      .values([
        { ...base, id: "v1", word: "one", mastered: false },
        { ...base, id: "v2", word: "two", mastered: false },
        { ...base, id: "v3", word: "three", mastered: true },
      ]);
    expect(await libraryRepo.countVocabulary(db(), "learner", false)).toBe(2);
  });
});
