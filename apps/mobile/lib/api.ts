import { expoClient } from "@better-auth/expo/client";
import NetInfo from "@react-native-community/netinfo";
import { createApiClient, createFoxingQueryClient, keys } from "@foxing/client";
import type { ShelfStatus } from "@foxing/types";
import { focusManager, onlineManager } from "@tanstack/react-query";
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import { Alert, AppState } from "react-native";
import { enqueue, flush, type SyncTransport } from "./sync-queue";

export const API_URL = process.env.EXPO_PUBLIC_API_URL || "https://foxing.app";

export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    expoClient({ scheme: "foxing", storagePrefix: "foxing", storage: SecureStore }),
    emailOTPClient(),
  ],
});

let lastCookie = "";

export async function sessionHeaders(): Promise<Record<string, string>> {
  lastCookie = await authClient.getCookie();
  return lastCookie ? { Cookie: lastCookie } : {};
}

// React Native's WebSocket takes request headers as a third argument (the club live
// socket needs the session cookie); the DOM type the compiler also loads does not.
const NativeWebSocket = WebSocket as unknown as new (
  url: string,
  protocols: null,
  options: { headers: Record<string, string> },
) => WebSocket;

export const api = createApiClient({
  baseUrl: API_URL,
  headers: sessionHeaders,
  credentials: "omit",
  openSocket: (url) =>
    new NativeWebSocket(url, null, { headers: lastCookie ? { Cookie: lastCookie } : {} }),
});

export const queryClient = createFoxingQueryClient();

onlineManager.setEventListener((setOnline) =>
  NetInfo.addEventListener((state) => setOnline(!!state.isConnected)),
);
AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));

const syncTransport: SyncTransport = async (path, init) =>
  fetch(`${API_URL}${path}`, {
    ...init,
    credentials: "omit",
    headers: { ...(init.headers as Record<string, string>), ...(await sessionHeaders()) },
  });

const KEPT_PRIVATE: Record<string, string> = {
  seat_ended: "Your seat in this read has ended, so the note was kept for you alone.",
  chapter_closed: "This chapter is not open in your read yet, so the note was kept for you alone.",
  not_allowed:
    "The note has words Foxing does not allow in shared notes, so it was kept for you alone.",
  unknown_visibility: "Only notes on a classic can be public, so the note was kept for you alone.",
};

export async function syncNow(): Promise<void> {
  const { pushed, keptPrivate } = await flush(syncTransport);
  // A shared note the server kept private is said, never passed over in silence.
  if (keptPrivate[0])
    Alert.alert(
      "Saved as private",
      KEPT_PRIVATE[keptPrivate[0]] ?? "This note could not be shared.",
    );
  if (pushed === 0) return;
  for (const key of [
    keys.library,
    keys.today,
    keys.stats,
    keys.streak,
    keys.vocabulary,
    keys.diary,
    // A book marked finished opens its forum's chapters.
    keys.readPages,
    ["annotations"],
  ]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

onlineManager.subscribe((online) => {
  if (online) void syncNow();
});

export async function queueWrite(input: Parameters<typeof enqueue>[0]): Promise<string> {
  const id = await enqueue(input);
  void syncNow();
  return id;
}

/**
 * A shelf change goes through the sync queue, so it survives being offline, and waits for the first flush so a refetch after it
 * does not read the old status. Offline the flush fails at once and the change stays queued; the cache already shows it.
 */
export async function queueShelfStatus(vars: {
  bookId: string;
  status: ShelfStatus | null;
}): Promise<void> {
  await enqueue(
    vars.status === null
      ? { resource: "user_book", verb: "delete", payload: { bookId: vars.bookId } }
      : {
          resource: "user_book",
          verb: "update",
          payload: { bookId: vars.bookId, status: vars.status },
        },
  );
  await syncNow();
}
