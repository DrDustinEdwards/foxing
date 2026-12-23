// Cloudflare RealtimeKit over its REST API: the calls a Foxing room needs and no others. The browser never talks to this API and never
// holds its key; it gets one participant token, made here after the gate (domain/video-rooms.ts) has said yes.
//
// Each call is `https://api.cloudflare.com/client/v4/accounts/{account_id}/realtime/kit/{app_id}/...` with an API token that has
// the "Realtime Admin" permission, and answers `{ success, data }` (Cloudflare API reference, Realtime Kit, read 2026-12-22).
import { logEvent } from "@dustinedwards/site-runtime/log";
import { DomainError } from "../domain/errors";
import { HOST_PRESET, MEMBER_PRESET, roomPresets } from "./presets";

/** The three settings, all Worker secrets. Any one missing: no rooms, and the routes say so (`roomsNotSetUp`). */
export type RoomEnv = {
  /** The Cloudflare account that owns the RealtimeKit app (32 hex characters). */
  REALTIMEKIT_ACCOUNT_ID?: string;
  /** The RealtimeKit app's id, from Realtime > RealtimeKit in the dashboard. */
  REALTIMEKIT_APP_ID?: string;
  /** A Cloudflare API token with the Realtime Admin permission. Never logged, never sent to a browser. */
  REALTIMEKIT_API_TOKEN?: string;
};

export interface RoomParticipant {
  participantId: string;
  /** What the browser's SDK joins with. It names one person in one room and stops working at `expiresAt`. */
  token: string;
}

export interface RoomClient {
  /** Makes the two Foxing presets in the app when they are not there yet. */
  ensurePresets(): Promise<void>;
  /** A new room that records nothing, streams nothing and keeps no chat. */
  createRoom(title: string): Promise<{ roomId: string }>;
  addParticipant(
    roomId: string,
    person: { userId: string; name: string; host: boolean; expiresAt: Date },
  ): Promise<RoomParticipant>;
  /** A fresh token for someone already added, when they come back to the room. */
  refreshToken(roomId: string, participantId: string, expiresAt: Date): Promise<{ token: string }>;
  /** Puts one person out of the live call and takes their place in the room away. */
  removeParticipant(roomId: string, participantId: string): Promise<void>;
  /** Puts everyone out, ends the call and shuts the room to new joins. */
  closeRoom(roomId: string): Promise<void>;
}

export const roomsNotSetUp = () =>
  new DomainError("video_not_set_up", "Video rooms are not set up on Foxing yet.", 503);

/** The reader is told only that the service failed; the log says which call and how. */
function roomServiceFailed(fields: Record<string, unknown>) {
  logEvent("video_call_failed", fields, { level: "error" });
  return new DomainError("video_unavailable", "The video service did not answer. Try again.", 502);
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The client when all three settings are present, else null. `fetcher` is the stand-in the tests give. */
export function roomClient(
  env: RoomEnv,
  fetcher: Fetch = (u, i) => fetch(u, i),
): RoomClient | null {
  const { REALTIMEKIT_ACCOUNT_ID: account, REALTIMEKIT_APP_ID: app } = env;
  const key = env.REALTIMEKIT_API_TOKEN;
  if (!account || !app || !key) return null;
  const base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/realtime/kit/${encodeURIComponent(app)}`;

  /** One call. `quiet` statuses are answers that mean "already so" (no live call to end) and are not failures. */
  async function call<T>(
    method: string,
    path: string,
    body?: unknown,
    quiet: number[] = [],
  ): Promise<T | null> {
    let res: Response;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw roomServiceFailed({ method, path, error: err });
    }
    if (quiet.includes(res.status)) return null;
    if (!res.ok) throw roomServiceFailed({ method, path, status: res.status });
    const json = (await res.json().catch(() => null)) as { data?: T } | null;
    return json?.data ?? null;
  }

  const need = <T>(value: T | null | undefined): T => {
    if (value == null) throw roomServiceFailed({ error: "an answer without its id or token" });
    return value;
  };
  const meeting = (roomId: string) => `/meetings/${encodeURIComponent(roomId)}`;
  const participant = (roomId: string, id: string) =>
    `${meeting(roomId)}/participants/${encodeURIComponent(id)}`;

  return {
    async ensurePresets() {
      const have = await call<{ name?: string }[]>("GET", "/presets?search=foxing_&per_page=50");
      const names = new Set((have ?? []).map((p) => p.name));
      for (const preset of roomPresets()) {
        if (!names.has(preset.name)) await call("POST", "/presets", preset);
      }
    },

    async createRoom(title) {
      const made = await call<{ id?: string }>("POST", "/meetings", {
        title,
        record_on_start: false,
        live_stream_on_start: false,
        persist_chat: false,
        transcribe_on_end: false,
        summarize_on_end: false,
      });
      return { roomId: need(made?.id) };
    },

    async addParticipant(roomId, person) {
      const added = await call<{ id?: string; token?: string }>(
        "POST",
        `${meeting(roomId)}/participants`,
        {
          custom_participant_id: person.userId,
          name: person.name,
          preset_name: person.host ? HOST_PRESET : MEMBER_PRESET,
          // "The window is [not_before, expires_on)": the token cannot be used once the room's time is up.
          token: { expires_on: person.expiresAt.toISOString() },
        },
      );
      return { participantId: need(added?.id), token: need(added?.token) };
    },

    async refreshToken(roomId, participantId, expiresAt) {
      const made = await call<{ token?: string }>(
        "POST",
        `${participant(roomId, participantId)}/token`,
        { expires_on: expiresAt.toISOString() },
      );
      return { token: need(made?.token) };
    },

    async removeParticipant(roomId, participantId) {
      // Kick: "Every connection of each participant is removed from the session." 404: no call is live.
      await call(
        "POST",
        `${meeting(roomId)}/active-session/kick`,
        { participant_ids: [participantId] },
        [404],
      );
      await call("DELETE", participant(roomId, participantId), undefined, [404]);
    },

    async closeRoom(roomId) {
      // Kick-all: "Kicks all participants from an active session ... and ends the session." 404: no call is live.
      await call("POST", `${meeting(roomId)}/active-session/kick-all`, undefined, [404]);
      // "Users will not be able to join an INACTIVE meeting."
      await call("PATCH", meeting(roomId), { status: "INACTIVE" }, [404]);
    },
  };
}
