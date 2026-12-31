import { expoClient } from "@better-auth/expo/client";
import NetInfo from "@react-native-community/netinfo";
import {
  type AskToShare,
  createApiClient,
  createFoxingQueryClient,
  failedRequestMessage,
  keys,
} from "@foxing/client";
import { SHARE_CONSENT } from "@foxing/client/sharing";
import type { ShelfStatus } from "@foxing/types";
import { focusManager, onlineManager } from "@tanstack/react-query";
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import * as Sentry from "@sentry/react-native";
import { Alert, AppState } from "react-native";
import { API_URL } from "./web-url";
import { enqueue, flush, shareAgain, type SyncOp, type SyncTransport } from "./sync-queue";

export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    expoClient({ scheme: "foxing", storagePrefix: "foxing", storage: SecureStore }),
    emailOTPClient(),
  ],
});

const session = authClient.$store.atoms.session!;

let signIn: Record<string, string> = {};
export async function sessionHeaders(): Promise<Record<string, string>> {
  const cookie = await authClient.getCookie();
  signIn = cookie ? { Cookie: cookie } : {};
  return signIn;
}
// A socket opens without waiting, so it takes the headers last read: they are read again whenever the reader changes.
session.listen(() => void sessionHeaders());

export const readerId = (): string | null =>
  (session.get() as { data: { user: { id: string } } | null }).data?.user.id ?? null;

/** Where something of the signed-in reader's is kept on the phone (AsyncStorage), so the next reader on it never meets it. */
export function readerKey(name: string): string {
  const userId = readerId();
  if (!userId) throw new Error("Nobody is signed in.");
  return `reader.${userId}.${name}`;
}

// React Native's WebSocket takes request headers as a third argument (the club live
// socket needs the session cookie); the DOM type the compiler also loads does not.
const NativeWebSocket = WebSocket as unknown as new (
  url: string,
  protocols: null,
  options: { headers: Record<string, string> },
) => WebSocket;

const askToShare: AskToShare = (privately) =>
  new Promise((resolve) => {
    Alert.alert(
      SHARE_CONSENT.title,
      SHARE_CONSENT.body,
      [
        {
          text: SHARE_CONSENT.refuse(privately),
          style: "cancel",
          onPress: () => resolve(false),
        },
        { text: SHARE_CONSENT.agree, onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });

export const api = createApiClient({
  askToShare,
  baseUrl: API_URL,
  headers: sessionHeaders,
  credentials: "omit",
  openSocket: (url) => new NativeWebSocket(url, null, { headers: signIn }),
});

export const queryClient = createFoxingQueryClient();
// A write is tried at once, even offline: it is refused with a word to the reader, or goes to the queue. Left to itself it would wait in
// memory for a connection, saying nothing, and be lost with the app.
queryClient.setDefaultOptions({
  ...queryClient.getDefaultOptions(),
  mutations: { ...queryClient.getDefaultOptions().mutations, networkMode: "always" },
});

onlineManager.setEventListener((setOnline) =>
  NetInfo.addEventListener((state) =>
    setOnline(!!state.isConnected && state.isInternetReachable !== false),
  ),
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

export const QUEUE = "sync_queue";

/** Notes written before their writer was asked are private on the server. A yes sends each again, to be shared as it was meant. */
async function askAndShare(ops: SyncOp[], reader: string) {
  // The question can wait on the screen while another reader signs in.
  if (!(await askToShare(true)) || readerId() !== reader) return;
  try {
    await api.post("/me/share-consent");
    await shareAgain(readerKey(QUEUE), ops);
    await syncNow();
  } catch (error) {
    Alert.alert(
      "Saved as private",
      failedRequestMessage(error) ?? "This note could not be shared.",
    );
  }
}

async function sendQueue(): Promise<void> {
  const reader = readerId();
  if (!reader) return;
  try {
    const {
      answered,
      keptPrivate: kept,
      notDeleted,
    } = await flush(readerKey(QUEUE), syncTransport, () => readerId() === reader);
    const unasked = kept.flatMap((k) => (k.why === "not_agreed" ? [k.op] : []));
    if (unasked.length > 0) void askAndShare(unasked, reader);
    const keptPrivate = kept.flatMap((k) => (k.why === "not_agreed" ? [] : [k.why]));
    // A shared note the server kept private is said, never passed over in silence.
    const why =
      keptPrivate[0] && (KEPT_PRIVATE[keptPrivate[0]] ?? "This note could not be shared.");
    if (why)
      Alert.alert(
        "Saved as private",
        keptPrivate.length === 1 ? why : `${keptPrivate.length} notes were kept private. ${why}`,
      );
    if (notDeleted > 0)
      Alert.alert(
        "Kept",
        `${notDeleted === 1 ? "Something you deleted was" : `${notDeleted} things you deleted were`} changed on another device after that, and kept.`,
      );
    // Refused ones count too: the screens then show what the server has, not what was typed here.
    if (answered === 0) return;
    for (const queryKey of [
      keys.library,
      keys.today,
      keys.stats,
      keys.streak,
      keys.vocabulary,
      keys.diary,
      // A chapter or a book finished opens its talk in every read of the book.
      keys.reads,
      keys.readerPages,
      keys.allAnnotations,
    ])
      void queryClient.invalidateQueries({ queryKey });
  } catch (error) {
    Sentry.captureException(error);
  }
}

let sending: Promise<void> = Promise.resolve();
let next: Promise<void> | null = null;
/** Sends what is queued. Asked for during a send, it waits for one more, so what was added since has been sent too. */
export function syncNow(): Promise<void> {
  next ??= sending.then(() => {
    next = null;
    return sendQueue();
  });
  return (sending = next);
}

onlineManager.subscribe((online) => {
  if (online) void syncNow();
});

/** Keeps a write on the phone until it is sent. False, and the reader is told, when it could not be kept. */
export async function queueWrite(input: Parameters<typeof enqueue>[1]): Promise<boolean> {
  if (!readerId()) {
    Alert.alert("Not saved", "You are signed out. Sign in again to keep your changes.");
    return false;
  }
  try {
    await enqueue(readerKey(QUEUE), input);
  } catch (error) {
    Sentry.captureException(error);
    Alert.alert("Not saved", "This phone could not keep your last change. Is its storage full?");
    return false;
  }
  void syncNow();
  return true;
}

/**
 * A shelf change goes through the sync queue, so it survives being offline, and waits for the first send so a refetch after it
 * does not read the old status. Offline the send fails at once and the change stays queued; the cache already shows it.
 */
export async function queueShelfStatus(vars: {
  bookId: string;
  status: ShelfStatus | null;
}): Promise<void> {
  const { bookId, status } = vars;
  await enqueue(
    readerKey(QUEUE),
    status === null
      ? { resource: "user_book", verb: "delete", payload: { bookId } }
      : { resource: "user_book", verb: "update", payload: { bookId, status } },
  );
  await syncNow();
}
