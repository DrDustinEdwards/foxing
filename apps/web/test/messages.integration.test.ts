import type * as W from "@foxing/types";
import { companion, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedBook, seedUser, testApi, db, wipe } from "./test-api";

// The model stands in as: hold whatever says SELL, clear the rest.
const screening: companion.StructuredCaller = async (args) => ({
  value: String(args.messages[0]?.content).includes("SELL") ? { harm: "spam" } : { harm: "none" },
  usage: companion.emptyUsage(),
});
async function call<T = Record<string, never>>(
  path: string,
  user: string,
  method = "GET",
  body?: unknown,
) {
  const res = await callApi(
    testApi({ checkAdminAccess: async () => true, resolveStructuredCaller: () => screening }),
    path,
    { method, user, body },
  );
  return { status: res.status, body: (res.status === 204 ? {} : await res.json()) as T };
}
type Sent = { conversationId: string; message: W.MessageItem };
const send = (from: string, to: string, body: string) =>
  call<Sent>("/messages", from, "POST", { toUserId: to, body });
const list = async (user: string) => (await call<W.MessagesPage>("/messages", user)).body;
const open = async (user: string, id: string) =>
  (await call<W.ConversationPage>(`/messages/${id}`, user)).body;
const notices = (userId: string) =>
  db().select().from(schema.notifications).where(eq(schema.notifications.userId, userId));
const adult = { adultConfirmedAt: new Date(), messagesOnAt: new Date() };

describe("one-to-one messages", () => {
  beforeEach(async () => {
    const d = db();
    await wipe();
    await seedBook("b1");
    // Ana, Bob and Cy are adults with messages on, in one read. Dee is in it too, with messages off. Eve shares nothing.
    for (const id of ["ana", "bob", "cy", "eve", "admin"]) await seedUser(id, "free", adult);
    await seedUser("dee", "free", { adultConfirmedAt: new Date() });
    await seedUser("kid");
    await d.insert(schema.clubs).values({
      id: "c1",
      name: "C",
      creatorId: "ana",
      currentBookId: "b1",
      publishedAt: new Date(),
    });
    await d
      .insert(schema.clubMembers)
      .values(["ana", "bob", "cy", "dee", "kid"].map((userId) => ({ clubId: "c1", userId })));
  });

  it("is off until an adult turns it on, and never on for a reader who has not said they are 18", async () => {
    expect((await call("/messages", "")).status).toBe(401);
    expect(await list("dee")).toMatchObject({ on: false, adult: true, conversations: [] });
    expect((await send("dee", "ana", "Hello")).status).toBe(403);
    expect((await call("/me/messages", "kid", "PUT", { on: true })).status).toBe(403);
    expect((await call("/me/messages", "dee", "PUT", { on: true })).status).toBe(200);
    expect((await list("dee")).on).toBe(true);
    expect((await send("dee", "ana", "Hello")).status).toBe(201);
    // Off again: nobody can write to her, and what was said stays readable.
    await call("/me/messages", "dee", "PUT", { on: false });
    expect((await send("ana", "dee", "Hi")).status).toBe(403);
    expect((await list("dee")).conversations).toHaveLength(1);
  });

  it("reaches only a reader who shares a club or a read, takes messages and has not blocked", async () => {
    expect((await send("ana", "eve", "Hello")).status).toBe(403);
    expect((await send("ana", "kid", "Hello")).status).toBe(403);
    expect((await send("ana", "ana", "Hello")).status).toBe(422);
    expect((await send("ana", "nobody", "Hello")).status).toBe(403);
    const people = (await call<W.MessagePeople>("/messages/people", "ana")).body.people;
    expect(people.map((p) => p.id)).toEqual(["bob", "cy"]);
    expect((await call<W.MessageWith>("/messages/with/dee", "ana")).body.bar).toBe("them");
    expect((await call<W.MessageWith>("/messages/with/eve", "ana")).body.bar).toBe("apart");

    await db().insert(schema.blocks).values({ blockerId: "bob", blockedId: "ana" });
    expect((await send("ana", "bob", "Hello")).status).toBe(403);
    expect((await call("/messages/with/bob", "ana")).status).toBe(404);
    expect((await call<W.MessagePeople>("/messages/people", "ana")).body.people).toHaveLength(1);
    // A seat given up ends it too.
    await db()
      .update(schema.clubMembers)
      .set({ status: "left" })
      .where(eq(schema.clubMembers.userId, "cy"));
    expect((await send("ana", "cy", "Hello")).status).toBe(403);
  });

  it("a block hides a waiting request and an open conversation from both, and ends the writing", async () => {
    const asked = (await send("ana", "bob", "Hello")).body.conversationId;
    const answered = (await send("ana", "cy", "Hello")).body.conversationId;
    expect((await call(`/messages/${answered}/accept`, "cy", "POST")).status).toBe(200);
    await db()
      .insert(schema.blocks)
      .values(["bob", "cy"].map((blockerId) => ({ blockerId, blockedId: "ana" })));
    for (const [id, other] of [
      [asked, "bob"],
      [answered, "cy"],
    ]) {
      for (const reader of ["ana", other]) {
        expect((await list(reader)).conversations).toEqual([]);
        expect((await call(`/messages/${id}`, reader)).status).toBe(404);
      }
      expect((await send("ana", other, "Again")).status).toBe(403);
      expect((await send(other, "ana", "Again")).status).toBe(403);
    }
  });

  it("begins with a request the other reader accepts, declines or answers", async () => {
    const first = await send("ana", "bob", "Did you finish chapter three?");
    expect(first.status).toBe(201);
    const id = first.body.conversationId;
    // One message, then she waits.
    expect((await send("ana", "bob", "Hello?")).status).toBe(409);
    expect((await list("ana")).conversations[0]).toMatchObject({ state: "request_out", unread: 0 });
    expect((await list("bob")).conversations[0]).toMatchObject({
      state: "request_in",
      unread: 1,
      with: { id: "ana" },
    });
    expect((await notices("bob")).map((n) => [n.type, n.body])).toEqual([
      ["message_request", "ana would like to message you."],
    ]);
    // Only the reader asked may answer.
    expect((await call(`/messages/${id}/accept`, "ana", "POST")).status).toBe(409);
    expect((await call(`/messages/${id}/accept`, "cy", "POST")).status).toBe(404);
    expect((await call(`/messages/${id}`, "cy")).status).toBe(404);

    expect((await call(`/messages/${id}/accept`, "bob", "POST")).status).toBe(200);
    const page = await open("bob", id);
    // Asking for it marks nothing: the page says when it is open.
    expect(page).toMatchObject({ bar: null, conversation: { state: "open", unread: 1 } });
    expect((await call(`/messages/${id}/seen`, "cy", "POST")).status).toBe(404);
    expect((await call(`/messages/${id}/seen`, "bob", "POST")).status).toBe(200);
    expect((await open("bob", id)).conversation.unread).toBe(0);
    expect(page.messages.map((m) => [m.mine, m.body])).toEqual([
      [false, "Did you finish chapter three?"],
    ]);
    expect(
      (await call<Sent>(`/messages/${id}`, "bob", "POST", { body: "Last night." })).status,
    ).toBe(201);
    expect((await list("ana")).conversations[0]).toMatchObject({ state: "open", unread: 1 });
    expect((await notices("ana")).map((n) => n.type)).toEqual(["message"]);
    // No notice carries what was said.
    expect(JSON.stringify(await notices("ana"))).not.toContain("Last night");

    // A request declined is never told, and leaves the list of the reader who declined it.
    const other = (await send("ana", "cy", "Hello Cy")).body.conversationId;
    expect((await call(`/messages/${other}/decline`, "cy", "POST")).status).toBe(200);
    expect((await list("cy")).conversations).toHaveLength(0);
    expect((await list("ana")).conversations.find((c) => c.id === other)?.state).toBe(
      "request_out",
    );
    expect((await send("ana", "cy", "Again")).status).toBe(409);
    // Cy may think again: writing to Ana opens it.
    expect((await send("cy", "ana", "Sorry, hello")).body.conversationId).toBe(other);
    expect((await open("ana", other)).conversation.state).toBe("open");
  });

  it("answering a request accepts it", async () => {
    const id = (await send("ana", "bob", "Hello")).body.conversationId;
    expect((await send("bob", "ana", "Hello back")).body.conversationId).toBe(id);
    expect((await open("ana", id)).conversation.state).toBe("open");
    expect((await send("ana", "bob", "Good")).status).toBe(201);
  });

  it("takes words the filter allows, and holds what the check doubts for a person", async () => {
    expect((await send("ana", "bob", "   ")).status).toBe(422);
    expect((await send("ana", "bob", "x".repeat(2001))).status).toBe(422);
    expect(await send("ana", "bob", "kys")).toMatchObject({
      status: 422,
      body: { code: "not_allowed" },
    });
    expect(await db().select().from(schema.conversations)).toEqual([]);
    const held = await send("ana", "bob", "SELL your books to me");
    expect(held.body.message.held).toBe(true);
    const id = held.body.conversationId;
    // Bob sees no request and hears nothing; Ana sees her message marked as waiting.
    expect((await list("bob")).conversations).toHaveLength(0);
    expect(await notices("bob")).toHaveLength(0);
    expect((await open("ana", id)).messages[0]).toMatchObject({ held: true });
    const queue = (
      await call<{ items: { id: string; targetType: string; held: number }[] }>(
        "/admin/reports",
        "admin",
      )
    ).body.items;
    expect(queue).toMatchObject([{ targetType: "message", held: 1 }]);
    // The admin lets it through: now it is a request Bob can see.
    await call(`/admin/reports/${queue[0].id}`, "admin", "POST", { status: "dismissed" });
    expect((await list("bob")).conversations[0]).toMatchObject({ state: "request_in", unread: 1 });
    expect((await notices("bob")).map((n) => n.type)).toEqual(["message_request"]);

    // In an open conversation Bob looks while the next message is held: let through, it is new to him.
    await call(`/messages/${id}/accept`, "bob", "POST");
    await send("ana", "bob", "SELL them all to me");
    await call(`/messages/${id}/seen`, "bob", "POST");
    expect((await open("bob", id)).conversation.unread).toBe(0);
    const [next] = (await call<{ items: { id: string }[] }>("/admin/reports", "admin")).body.items;
    await call(`/admin/reports/${next.id}`, "admin", "POST", { status: "dismissed" });
    expect((await open("bob", id)).conversation.unread).toBe(1);
  });

  it("keeps a request waiting when its sender takes the words back, so it cannot be sent over and over", async () => {
    const first = (await send("ana", "bob", "Hello")).body.message;
    expect((await call(`/messages/sent/${first.id}`, "ana", "DELETE")).status).toBe(204);
    expect((await send("ana", "bob", "Hello again")).status).toBe(409);
    expect(await notices("bob")).toHaveLength(1);
  });

  it("lets the reader it was sent to report a message, keeping what was said before it", async () => {
    const id = (await send("ana", "bob", "Hello")).body.conversationId;
    await send("bob", "ana", "Hello back");
    const rude = (await send("ana", "bob", "You read like a child")).body.message;
    const report = (user: string) =>
      call("/reports", user, "POST", {
        targetType: "message",
        targetId: rude.id,
        reason: "harassment",
      });
    expect((await report("cy")).status).toBe(404);
    expect((await report("ana")).status).toBe(422);
    expect((await report("bob")).status).toBe(201);
    const [kept] = await db().select().from(schema.reports);
    expect(kept).toMatchObject({ reporterId: "bob", reportedUserId: "ana", targetType: "message" });
    expect(kept.reportedText).toBe(
      "Reported: Hello\n\nReporter: Hello back\n\nReported (the reported message): You read like a child",
    );
    // Ana takes it back: it leaves the conversation and stays on the report.
    expect((await call(`/messages/sent/${rude.id}`, "bob", "DELETE")).status).toBe(404);
    expect((await call(`/messages/sent/${rude.id}`, "ana", "DELETE")).status).toBe(204);
    expect((await open("bob", id)).messages.map((m) => m.body)).toEqual(["Hello back", "Hello"]);
    expect((await db().select().from(schema.reports))[0].reportedText).toContain("like a child");
    // The admin's yes to a report takes a message down for both readers.
    const again = (await send("ana", "bob", "And slow")).body.message;
    await call("/reports", "bob", "POST", {
      targetType: "message",
      targetId: again.id,
      reason: "harassment",
    });
    const [second] = await db()
      .select()
      .from(schema.reports)
      .where(eq(schema.reports.targetId, again.id));
    await call(`/admin/reports/${second.id}`, "admin", "POST", { status: "actioned" });
    expect((await open("ana", id)).messages.map((m) => m.body)).toEqual(["Hello back", "Hello"]);
  });

  it("stops a reader sending more requests in a day than a club needs", async () => {
    const d = db();
    for (let i = 0; i < 11; i++) {
      await seedUser(`m${i}`, "free", adult);
      await d.insert(schema.clubMembers).values({ clubId: "c1", userId: `m${i}` });
    }
    for (let i = 0; i < 10; i++) expect((await send("ana", `m${i}`, "Hello")).status).toBe(201);
    expect((await send("ana", "m10", "Hello")).status).toBe(409);
  });
});
