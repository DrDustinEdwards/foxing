// ClubRoom: the live layer for ONE book club, one Durable Object per club (idFromName(clubId)), so a broadcast can never
// reach another club.
// INVARIANT: fan-out ONLY. It never writes D1: every mutation goes through the HTTP API, which commits to D1 first and
// then calls broadcast() here, so this object holds no truth to drift. Who may hear a message is asked of D1 as each one goes out, so
// a seat that ended, by whatever road, hears nothing more: a refund, a deleted account and a deleted club have no step of their own.
// Uses the Hibernation API: presence is recomputed from ctx.getWebSockets() (attachments survive hibernation).
import { logEvent } from "@dustinedwards/site-runtime/log";
import { DurableObject } from "cloudflare:workers";
import type { ClubLiveHub } from "@foxing/api";
import { createDb, stillIn } from "@foxing/core";
import { PING_FRAME, PONG_FRAME, type ReadLiveMessage } from "@foxing/types";

type Attachment = { userId: string; clubId: string };
const seatOf = (ws: WebSocket) => ws.deserializeAttachment() as Attachment;

export class ClubRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // The runtime answers the keepalive ping itself so an idle room stays hibernated; webSocketMessage still answers a non-matching ping.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME));
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket upgrade.", { status: 426 });
    }
    // The API forwards both ids on the URL: a query param survives new Request(url, req) where headers are awkward.
    const { searchParams } = new URL(request.url);
    const [userId, clubId] = [searchParams.get("uid"), searchParams.get("club")];
    if (!userId || !clubId) return new Response("Missing user or club.", { status: 400 });

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ userId, clubId } satisfies Attachment);

    await this.broadcastPresence();
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    try {
      const parsed = JSON.parse(message) as { t?: string };
      if (parsed.t === "ping") this.send(ws, { t: "pong" });
    } catch (error) {
      // The client contract is {t:'ping'} only, so a frame that is not JSON is a client fault: log it, answer nothing.
      logEvent("club_room_bad_frame", { error }, { level: "warn" });
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.broadcastPresence([ws]);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.broadcastPresence([ws]);
  }

  /**
   * RPC: fan a committed write out to every socket in this club's room (called after the D1 commit). A message carries ids only for a
   * read's talk and notes: each screen asks again through the gated API.
   */
  async broadcast(message: ReadLiveMessage | ReadLiveMessage[]): Promise<void> {
    const messages = Array.isArray(message) ? message : [message];
    for (const ws of await this.seated()) {
      for (const m of messages) this.send(ws, m);
    }
  }

  /** The sockets of people who still have their seat, any other closed. `leaving` are closing by themselves. */
  private async seated(leaving: WebSocket[] = []): Promise<WebSocket[]> {
    const sockets = this.ctx.getWebSockets().filter((ws) => !leaving.includes(ws));
    if (sockets.length === 0) return [];
    const users = [...new Set(sockets.map((ws) => seatOf(ws).userId))];
    const still = await stillIn(createDb(this.env.DB), seatOf(sockets[0]).clubId, users);
    return sockets.filter((ws) => {
      if (still.has(seatOf(ws).userId)) return true;
      ws.close(1008, "No longer a member");
      return false;
    });
  }

  private send(ws: WebSocket, message: ReadLiveMessage): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // A socket may have died between hibernation and this send; skip it.
    }
  }

  private async broadcastPresence(leaving: WebSocket[] = []): Promise<void> {
    const sockets = await this.seated(leaving);
    const users = [...new Set(sockets.map((ws) => seatOf(ws).userId))];
    const payload: ReadLiveMessage = { t: "presence", users };
    for (const ws of sockets) this.send(ws, payload);
  }
}

/** The API's live hub over the ClubRoom namespace; broadcast() runs only after a write commits to D1. */
export function clubRoomHub(ns: DurableObjectNamespace<ClubRoom>): ClubLiveHub {
  return {
    async broadcast(clubId, message) {
      await ns.getByName(clubId).broadcast(message);
    },
    async connect(clubId, userId, request) {
      const url = new URL(request.url);
      url.searchParams.set("uid", userId);
      url.searchParams.set("club", clubId);
      return ns.getByName(clubId).fetch(new Request(url, request));
    },
  };
}
