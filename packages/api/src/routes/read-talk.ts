// A read's talk: its general threads, each chapter's thread, posts, pins and removals. Thin handlers: session, validate, call core,
// where the gate decides who reads and who writes; then tell the read's open screens what changed, by id only.
import type { ReadLiveMessage } from "@foxing/types";
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Context } from "hono";
import { Hono } from "hono";
import {
  chapterNotes,
  clubPollsMeetingsDomain,
  createMeetingInput,
  createPollInput,
  createPostInput,
  createThreadInput,
  editPostInput,
  pinInput,
  postPhotos,
  readGate,
  readPosts,
  readTalk,
  removeInput,
  revealChapter,
  rsvpInput,
  views,
  votePollInput,
} from "@foxing/core";
import { errors } from "../error";
import { actorOf, parseJson, parseOptionalJson, requireSession } from "../http";
import { readBilling } from "./reads";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const readTalkRoutes = new Hono<Env>();

/** After the write has committed. The room is fan-out only: a failure there never fails a write that stands. */
export async function tellRead(c: Context<Env>, readId: string, live: ReadLiveMessage) {
  try {
    await c.get("hub").broadcast(readId, live);
  } catch (err) {
    logEvent("read_broadcast_failed", { read_id: readId, error: err }, { level: "error" });
  }
}

// A seat is checked before the upgrade, so nobody without one gets a socket into the read's room.
readTalkRoutes.get("/reads/:id/live", async (c) => {
  const session = requireSession(c);
  const gate = await readGate(c.get("db"), session.id, c.req.param("id"));
  if (!gate?.talk) throw errors.forbidden("Join this read to connect to it.");
  return c.get("hub").connect(gate.readId, session.id, c.req.raw);
});

readTalkRoutes.get("/reads/:id/chapters/:chapterId", async (c) => {
  const session = requireSession(c);
  const page = await views.chapterPage(
    c.get("db"),
    session.id,
    c.req.param("id"),
    c.req.param("chapterId"),
  );
  if (!page) throw errors.notFound("Chapter not found.");
  return c.json(page);
});

// "Show me anyway": the chapter's row as the reader now sees it, its talk open.
readTalkRoutes.post("/reads/:id/chapters/:chapterId/reveal", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const db = c.get("db");
  const { id, chapterId } = c.req.param();
  await revealChapter(db, session.id, id, chapterId, new Date());
  const page = await views.chapterPage(db, session.id, id, chapterId);
  if (!page) throw errors.notFound("Chapter not found.");
  return c.json({ chapter: page.chapter });
});

// Further pages of a chapter's group notes; the first comes with the chapter page.
readTalkRoutes.post("/reads/:id/chapters/:chapterId/posts", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, createPostInput);
  const { post, threadId, readId, live } = await readPosts.createChapterPost(
    c.get("db"),
    actor,
    c.req.param("id"),
    c.req.param("chapterId"),
    input,
  );
  await tellRead(c, readId, live);
  return c.json({ post, threadId }, 201);
});

readTalkRoutes.get("/reads/:id/chapters/:chapterId/notes", async (c) => {
  const session = requireSession(c);
  const db = c.get("db");
  const gate = await readGate(db, session.id, c.req.param("id"));
  const chapterId = c.req.param("chapterId");
  const notes = gate?.answers(chapterId).group
    ? (await chapterNotes(db, session.id, gate, chapterId, c.req.query("cursor") || undefined))
        .group
    : null;
  if (!notes) throw errors.notFound("Chapter not found.");
  return c.json(notes);
});

readTalkRoutes.get("/reads/:id/threads", async (c) => {
  const session = requireSession(c);
  return c.json(
    await readTalk.readThreads(
      c.get("db"),
      session.id,
      c.req.param("id"),
      c.req.query("cursor") || undefined,
      c.req.query("q")?.trim().slice(0, 120) || undefined,
    ),
  );
});

readTalkRoutes.post("/reads/:id/threads", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, createThreadInput);
  const { thread, readId, live } = await readTalk.createThread(
    c.get("db"),
    actor,
    c.req.param("id"),
    input,
  );
  await tellRead(c, readId, live);
  return c.json({ thread }, 201);
});

readTalkRoutes.get("/threads/:id", async (c) => {
  const session = requireSession(c);
  return c.json(
    await readTalk.threadPage(
      c.get("db"),
      session.id,
      c.req.param("id"),
      c.req.query("cursor") || undefined,
    ),
  );
});

readTalkRoutes.post("/threads/:id/posts", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, createPostInput);
  const { post, readId, live } = await readPosts.createPost(
    c.get("db"),
    actor,
    c.req.param("id"),
    input,
  );
  await tellRead(c, readId, live);
  return c.json({ post }, 201);
});

// A post's one picture: sent first as the raw bytes of the request, then named by the post. Served only to who may read the post.
readTalkRoutes.post("/posts/photos", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  if (!c.env.MEDIA) throw errors.serviceUnavailable("Pictures are not set up.");
  if (Number(c.req.header("Content-Length")) > postPhotos.PHOTO_MAX_BYTES)
    throw errors.tooLarge("That picture is over 5 MB.");
  return c.json(await postPhotos.addPostPhoto(c.env.MEDIA, session.id, c.req.raw.body), 201);
});

readTalkRoutes.get("/posts/:id/photo", async (c) => {
  const session = requireSession(c);
  const db = c.get("db");
  const id = c.req.param("id");
  const photo =
    c.env.MEDIA && (await readPosts.postViewer(db, session.id, id))
      ? await postPhotos.postPhoto(db, c.env.MEDIA, id)
      : null;
  if (!photo) throw errors.notFound("Post not found.");
  return new Response(photo.body, {
    headers: {
      "Content-Type": photo.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

readTalkRoutes.patch("/posts/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, editPostInput);
  const { post, readId, live } = await readPosts.editPost(
    c.get("db"),
    actor,
    c.req.param("id"),
    input,
  );
  await tellRead(c, readId, live);
  return c.json({ post });
});

// Its writer removes it; a leader takes another person's down, and may say why. Pins are the leaders'.
for (const [path, remove, pin] of [
  ["/threads/:id", readTalk.removeThread, readTalk.pinThread],
  ["/posts/:id", readPosts.removePost, readPosts.pinPost],
] as const) {
  readTalkRoutes.delete(path, rateLimit("write"), async (c) => {
    const session = requireSession(c);
    const { reason } = await parseOptionalJson(c, removeInput);
    const { readId, live } = await remove(c.get("db"), session.id, c.req.param("id"), reason);
    await tellRead(c, readId, live);
    return c.json({ ok: true });
  });
  readTalkRoutes.put(`${path}/pin`, rateLimit("write"), async (c) => {
    const session = requireSession(c);
    const { on } = await parseJson(c, pinInput);
    const { readId, live } = await pin(c.get("db"), session.id, c.req.param("id"), on);
    await tellRead(c, readId, live);
    return c.json({ ok: true });
  });
}

// Polls and meetings: the people leading make them, close a poll and call a meeting off; every seat votes and answers.
readTalkRoutes.post("/reads/:id/polls", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const db = c.get("db");
  const input = await parseJson(c, createPollInput);
  const made = await clubPollsMeetingsDomain.createPoll(db, actor, c.req.param("id"), input);
  const [poll] = await views.readPolls(db, [made], actor.userId);
  return c.json({ poll }, 201);
});

readTalkRoutes.post("/polls/:id/vote", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { ranks } = await parseJson(c, votePollInput);
  const { readId, live } = await clubPollsMeetingsDomain.votePoll(
    c.get("db"),
    actor,
    c.req.param("id"),
    ranks,
  );
  await tellRead(c, readId, live);
  return c.json({ ok: true });
});

readTalkRoutes.post("/polls/:id/close", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { readId, result, live } = await clubPollsMeetingsDomain.closePoll(
    c.get("db"),
    actor,
    c.req.param("id"),
  );
  await tellRead(c, readId, live);
  return c.json({ result });
});

readTalkRoutes.post("/reads/:id/meetings", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const db = c.get("db");
  const input = await parseJson(c, createMeetingInput);
  const made = await clubPollsMeetingsDomain.createMeeting(db, actor, c.req.param("id"), input);
  const [meeting] = await views.readMeetings(db, [made], actor.userId);
  return c.json({ meeting }, 201);
});

readTalkRoutes.post("/meetings/:id/cancel", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const db = c.get("db");
  const called = await clubPollsMeetingsDomain.cancelMeeting(
    db,
    actor,
    c.req.param("id"),
    readBilling(c),
  );
  const [meeting] = await views.readMeetings(db, [called], actor.userId);
  return c.json({ meeting });
});

readTalkRoutes.post("/meetings/:id/rsvp", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { status } = await parseJson(c, rsvpInput);
  await clubPollsMeetingsDomain.rsvpMeeting(
    c.get("db"),
    actor,
    c.req.param("id"),
    status,
    readBilling(c),
  );
  return c.json({ ok: true });
});
