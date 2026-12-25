import { type Page, type WebSocket, expect, test } from "@playwright/test";

// THE DURABLE OBJECT GATE. A post or a vote made in one browser context reaches a SECOND one on the same club without a
// reload: the ClubRoom fan-out (write -> D1 commit -> DO notify). Both contexts are the Plus account (same account, two
// connections), which is enough; presence dedupes to one user by design. Then the live screen, a ranked poll, and a meeting's
// place and answers; the rest of a club's life is authed/club-life.spec.ts.

// Navigate, then wait until the page's club socket is live. A page renders from the
// server before it hydrates and opens its socket, so a write made in that window commits
// before this page is listening and never reaches it. The ClubRoom sends a presence frame
// to every socket it accepts, so the first frame received means the room has this page.
async function gotoLive(page: Page, url: string): Promise<void> {
  let live = false;
  const onSocket = (ws: WebSocket) => {
    if (new URL(ws.url()).pathname.endsWith("/live")) {
      ws.once("framereceived", () => {
        live = true;
      });
    }
  };
  page.on("websocket", onSocket);
  await page.goto(url);
  await expect.poll(() => live, { message: "the club live socket never opened" }).toBe(true);
  page.off("websocket", onSocket);
}

/** A thread of the club just started, open on its own page. */
async function openThread(page: Page): Promise<string> {
  await page.getByRole("button", { name: /^new thread$/i }).click();
  await page.getByLabel("Thread title").fill("Opening chapter");
  await page.getByRole("button", { name: /^post thread$/i }).click();
  await page.getByRole("link", { name: /opening chapter/i }).click();
  await expect(page).toHaveURL(/\/t\//);
  return page.url();
}

test.describe("clubs live layer (signed in, plus)", () => {
  let clubUrl = "";
  let suffix = "";

  // A club of the test's own: link only, so it is never listed. Its leader lands on its page.
  test.beforeEach(async ({ page }) => {
    test.setTimeout(60_000);
    suffix = Date.now().toString(36);
    await page.goto("/clubs/new", { waitUntil: "networkidle" });
    await page.getByLabel("Name", { exact: true }).fill(`Live Club ${suffix}`);
    await page.getByLabel("Who can find it").selectOption("private");
    await page.getByRole("button", { name: /^start the club$/i }).click();
    await expect(page).toHaveURL(/\/clubs\/(?!new$)[a-z0-9-]+$/);
    clubUrl = page.url();
  });

  // The run's own club is closed whether the test passed or not, and so is any an earlier run left behind, as their
  // leader would close them. The name carries the time it was made: a newer one may be another run's, still in use.
  test.afterEach(async ({ page, baseURL }) => {
    const headers = { origin: baseURL ?? "" };
    const mine = await page.request.get("/api/v1/clubs/mine", { headers });
    expect(mine.ok(), "the account's clubs were not listed to clean up").toBe(true);
    const { clubs } = (await mine.json()) as {
      clubs: { id: string; name: string }[];
    };
    const hourAgo = Date.now() - 3_600_000;
    for (const club of clubs) {
      const made = /^Live Club ([0-9a-z]+)$/.exec(club.name)?.[1];
      if (!made || (made !== suffix && parseInt(made, 36) > hourAgo)) continue;
      const closed = await page.request.delete(`/api/v1/clubs/${club.id}`, { headers });
      expect(closed.ok(), `${club.name} was not closed`).toBe(true);
    }
  });

  test("a post reaches the thread open in another context", async ({ page, browser }) => {
    const threadUrl = await openThread(page);
    const ctxB = await browser.newContext({ storageState: "e2e/.auth/plus.json" });
    const pageB = await ctxB.newPage();
    await gotoLive(pageB, threadUrl);
    await expect(pageB.getByRole("heading", { name: /opening chapter/i })).toBeVisible();

    // A posts; B, already listening, should see it arrive live (no manual reload).
    const postText = `The first chapter pulled me right in (${suffix}).`;
    await page.getByLabel("Add a reply").fill(postText);
    await page.getByRole("button", { name: /^post reply$/i }).click();
    await expect(page.getByText(postText)).toBeVisible();
    await expect(pageB.getByText(postText)).toBeVisible();

    await ctxB.close();
  });

  test("a vote moves the tally open in another context", async ({ page, browser }) => {
    // Create the poll first so B's page loads it, THEN vote so B sees the live tally.
    await page.getByRole("button", { name: /^new poll$/i }).click();
    await page.getByLabel("Poll question").fill("Next book?");
    await page.getByLabel("What are the choices?").selectOption("text");
    await page.getByLabel("Option 1").fill("Middlemarch");
    await page.getByLabel("Option 2").fill("Bleak House");
    await page.getByRole("button", { name: /^create poll$/i }).click();
    await expect(page.getByRole("button", { name: /^Middlemarch/ })).toBeVisible();

    const ctxB = await browser.newContext({ storageState: "e2e/.auth/plus.json" });
    const pageB = await ctxB.newPage();
    await gotoLive(pageB, clubUrl);
    await expect(pageB.getByRole("button", { name: /^Middlemarch/ })).toBeVisible();

    // A votes; B's tally for that option should update live to 1. The name is anchored
    // because once a vote exists the poll chart adds its own "Option Middlemarch" bar button.
    await page.getByRole("button", { name: /^Middlemarch/ }).click();
    await expect(pageB.getByRole("button", { name: /^Middlemarch/ })).toContainText("1");
    await ctxB.close();
  });

  test("an advertisement is held, and its writer sees that it waits", async ({ page }) => {
    await openThread(page);
    // This is the one place the real model answers; if its call fails the post shows unmarked and this fails. Deleting it
    // answers the question, so the live reports list keeps nothing of the test.
    const ad = `BUY 10,000 FOLLOWERS for $5!!! Limited offer, message me on Telegram @deals-${suffix} and send payment in crypto today`;
    await page.getByLabel("Add a reply").fill(ad);
    await page.getByRole("button", { name: /^post reply$/i }).click();
    const held = page.getByRole("listitem").filter({ hasText: ad });
    await expect(held.getByText(/only you can see this for now/i)).toBeVisible();
    await held.getByRole("button", { name: /^delete$/i }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(ad)).toHaveCount(0);
  });

  test("a ranked poll names its winner, and a hybrid meeting is answered and changed", async ({
    page,
  }) => {
    // A ranked poll: the choices pressed in order, the ballot cast, and the closed poll says who won.
    await page.getByRole("button", { name: /^new poll$/i }).click();
    await page.getByLabel("Poll question").fill("And after that?");
    await page.getByLabel("What are the choices?").selectOption("text");
    await page.getByLabel("Option 1").fill("Villette");
    await page.getByLabel("Option 2").fill("Romola");
    await page.getByLabel("How do people vote?").selectOption("irv");
    await page.getByRole("button", { name: /^create poll$/i }).click();
    const ranked = page.locator(".cap-card").filter({ hasText: "And after that?" });
    await expect(ranked.getByText(/ranked choice/i)).toBeVisible();
    await ranked.getByRole("button", { name: "Romola" }).click();
    await ranked.getByRole("button", { name: "Villette" }).click();
    await expect(ranked.getByRole("button", { name: "1. Romola" })).toBeVisible();
    await ranked.getByRole("button", { name: /^cast my vote$/i }).click();
    await expect(ranked.getByRole("button", { name: /^change my vote$/i })).toBeVisible();
    await ranked.getByRole("button", { name: /^close poll$/i }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Close poll" }).click();
    await expect(ranked.getByText("Romola won.")).toBeVisible();

    // A meeting with a place, a video link and room for one: answered, then changed.
    const meetings = page.locator("#meetings");
    await meetings.getByRole("button", { name: /^add$/i }).click();
    await page.getByLabel("What is the meeting?").fill("First meeting");
    await page
      .getByLabel("Starts")
      .fill(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 16));
    await page.getByLabel("Where").selectOption("hybrid");
    await page.getByLabel("Place", { exact: true }).fill("The Owl Cafe");
    await page.getByLabel("Video link").fill("https://example.com/call");
    await page.getByLabel(/how many can come/i).fill("1");
    await page.getByRole("button", { name: /^schedule$/i }).click();
    const meeting = meetings.locator("li").filter({ hasText: "First meeting" });
    await expect(meeting.getByText("The Owl Cafe")).toBeVisible();
    await expect(meeting.getByRole("link", { name: /join the video call/i })).toHaveAttribute(
      "href",
      "https://example.com/call",
    );
    await meeting.getByRole("button", { name: "Going" }).click();
    await expect(meeting.getByText("1 of 1 places taken")).toBeVisible();
    await meeting.getByLabel("What are you bringing?").fill("the wine");
    await meeting.getByRole("button", { name: "Save" }).click();
    await expect(meeting.getByText("(the wine)")).toBeVisible();
    await meeting.getByRole("button", { name: "Change" }).click();
    await page.getByLabel("Place", { exact: true }).fill("Upstairs room");
    await meetings.getByRole("button", { name: /^save$/i }).click();
    await expect(meeting.getByText("Upstairs room")).toBeVisible();
    await meeting.getByRole("button", { name: "Call off", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Call off" }).click();
    await expect(meeting.getByText("Called off")).toBeVisible();

    // The club's year page opens for its members: nothing in it on the club's first day.
    await page.getByRole("link", { name: /^our year$/i }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: new RegExp(`^Live Club ${suffix} in \\d{4}$`) }),
    ).toBeVisible();
    await expect(page.getByText("Nothing from this year yet.")).toBeVisible();
  });
});
