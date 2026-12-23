// One-to-one messages (core domain/messages.ts). A message is reported through POST /reports with the target type "message".
import { messagesDomain, messagesOnInput, sendMessageInput, startMessageInput } from "@foxing/core";
import { Hono } from "hono";
import { actorOf, parseJson, queryText, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const messageRoutes = new Hono<Env>();

messageRoutes.put("/me/messages", rateLimit("write"), async (c) => {
  const { on } = await parseJson(c, messagesOnInput);
  await messagesDomain.setMessagesOn(c.get("db"), requireSession(c).id, on);
  return c.json({ on });
});

messageRoutes.get("/messages", async (c) =>
  c.json(
    await messagesDomain.listConversations(
      c.get("db"),
      requireSession(c).id,
      queryText(c, "cursor"),
    ),
  ),
);

messageRoutes.get("/messages/people", async (c) =>
  c.json(await messagesDomain.messagePeople(c.get("db"), requireSession(c).id)),
);

messageRoutes.get("/messages/with/:userId", async (c) =>
  c.json(
    await messagesDomain.messageWith(c.get("db"), requireSession(c).id, c.req.param("userId")),
  ),
);

messageRoutes.post("/messages", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { toUserId, body } = await parseJson(c, startMessageInput);
  return c.json(await messagesDomain.sendMessage(c.get("db"), actor, toUserId, body), 201);
});

messageRoutes.get("/messages/:id", async (c) =>
  c.json(
    await messagesDomain.openConversation(
      c.get("db"),
      requireSession(c).id,
      c.req.param("id"),
      queryText(c, "cursor"),
    ),
  ),
);

messageRoutes.post("/messages/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { body } = await parseJson(c, sendMessageInput);
  return c.json(await messagesDomain.reply(c.get("db"), actor, c.req.param("id"), body), 201);
});

messageRoutes.post("/messages/:id/seen", rateLimit("write"), async (c) => {
  await messagesDomain.markSeen(c.get("db"), requireSession(c).id, c.req.param("id"));
  return c.json({ ok: true });
});

for (const [path, accept] of [
  ["/messages/:id/accept", true],
  ["/messages/:id/decline", false],
] as const)
  messageRoutes.post(path, rateLimit("write"), async (c) => {
    await messagesDomain.answerRequest(
      c.get("db"),
      requireSession(c).id,
      c.req.param("id"),
      accept,
    );
    return c.json({ ok: true });
  });

messageRoutes.delete("/messages/sent/:messageId", rateLimit("write"), async (c) => {
  await messagesDomain.removeMessage(c.get("db"), requireSession(c).id, c.req.param("messageId"));
  return c.body(null, 204);
});
