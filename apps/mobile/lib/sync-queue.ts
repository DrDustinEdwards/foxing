import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";
import { uuid } from "expo";
import { Alert } from "react-native";

export type SyncResource =
  | "annotation"
  | "user_book"
  | "session"
  | "vocabulary"
  | "diary"
  | "reader_chapter";
export type SyncVerb = "create" | "update" | "delete";

export interface SyncOp {
  id: string;
  resource: SyncResource;
  verb: SyncVerb;
  payload?: Record<string, unknown>;
  clientTs: number;
}

interface SyncOpResult {
  id: string;
  status: "applied" | "skipped";
  action: string;
  reason?: string;
  error?: string;
  /** The server could not apply it for a reason that may pass: keep it queued. */
  retry?: boolean;
  /** A note meant to be shared that the server saved as private instead, and why. */
  keptPrivate?: string | null;
}

interface SyncPushResponse {
  results: SyncOpResult[];
}

export type SyncTransport = (path: string, init: RequestInit) => Promise<Response>;

const MAX_BATCH = 500;

/** The id a new row is saved under, made here so it can be written before the server answers: a random UUID from the phone's own generator. */
export const clientId = (): string => uuid.v4();

/** Throws when the storage cannot be read, so nothing is written over a queue that was not seen. */
async function readQueue(key: string): Promise<SyncOp[]> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as SyncOp[];
  } catch (error) {
    Sentry.captureException(error);
    await AsyncStorage.removeItem(key);
    Alert.alert(
      "Some changes were lost",
      "Changes made on this phone that had not reached Foxing yet could not be read.",
    );
    return [];
  }
}

const writeQueue = (key: string, ops: SyncOp[]) => AsyncStorage.setItem(key, JSON.stringify(ops));

let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

/** How many writes are still waiting on the phone. */
export const queued = (key: string): Promise<number> =>
  exclusive(async () => (await readQueue(key)).length);

/** `key` is where the signed-in reader's queue is kept. */
export async function enqueue(
  key: string,
  input: {
    resource: SyncResource;
    verb: SyncVerb;
    payload?: Record<string, unknown>;
    id?: string;
  },
): Promise<void> {
  const op: SyncOp = {
    id: input.id ?? clientId(),
    resource: input.resource,
    verb: input.verb,
    // A delete keeps a payload only where the row has no id of its own (a shelf entry is keyed by its book).
    payload: input.verb === "delete" ? input.payload : (input.payload ?? {}),
    clientTs: Date.now(),
  };
  await exclusive(async () => writeQueue(key, [...(await readQueue(key)), op]));
}

// Rows whose delete has been sent since the app started. One not sent yet is still in the queue.
const deleted = new Set<string>();

/** Queues notes again, to be shared as they were meant, except any deleted since. */
export async function shareAgain(key: string, ops: SyncOp[]): Promise<void> {
  await exclusive(async () => {
    const queue = await readQueue(key);
    const gone = (id: string) =>
      deleted.has(id) || queue.some((op) => op.id === id && op.verb === "delete");
    const again = ops
      .filter((op) => !gone(op.id))
      .map((op): SyncOp => ({ ...op, verb: "update", clientTs: Date.now() }));
    await writeQueue(key, [...queue, ...again]);
  });
}

/**
 * Sends the queue in batches. The server answers a batch op by op, in order; an answered op leaves the queue, whether it was applied
 * or refused. One pass at a time: the caller sees to that. `answered` counts the ops the server settled, `notDeleted` the
 * deletes it did not make because the thing was changed elsewhere later. A note deleted after it was kept private is not in
 * `keptPrivate`. `stillTheirs` is asked before each batch: the queue is one reader's, and is not sent once another has signed in.
 */
export async function flush(
  key: string,
  transport: SyncTransport,
  stillTheirs: () => boolean = () => true,
): Promise<{ answered: number; keptPrivate: { why: string; op: SyncOp }[]; notDeleted: number }> {
  let answered = 0;
  let notDeleted = 0;
  const keptPrivate: { why: string; op: SyncOp }[] = [];
  for (;;) {
    const batch = (await exclusive(() => readQueue(key))).slice(0, MAX_BATCH);
    if (batch.length === 0 || !stillTheirs()) break;
    let res: Response;
    try {
      res = await transport("/api/v1/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ops: batch }),
      });
    } catch {
      // No connection: the queue waits for one.
      break;
    }
    if (!res.ok) {
      // A signed-out reader, a full minute, or a server having a bad moment passes. Any other refusal of a whole batch is a bug.
      if (res.status < 500 && res.status !== 401 && res.status !== 429)
        Sentry.captureMessage(`sync refused: HTTP ${res.status}`, "error");
      break;
    }
    const body = (await res.json().catch(() => null)) as SyncPushResponse | null;
    // An op the server marked retry (a store error) stays queued, and so do the later ones on the same row, which must follow it.
    const held = new Set<string>();
    const settled = batch.map((op, i) => {
      const result = body?.results[i];
      if (!result || result.retry || held.has(op.id)) {
        held.add(op.id);
        return false;
      }
      // What the op said is the reader's own and is not reported.
      if (result.error)
        Sentry.captureMessage(
          `sync op refused: ${op.resource} ${op.verb} ${result.error}`,
          "error",
        );
      if (result.keptPrivate) keptPrivate.push({ why: result.keptPrivate, op });
      if (op.verb === "delete") deleted.add(op.id);
      if (op.verb === "create") deleted.delete(op.id);
      if (op.verb === "delete" && result.reason === "stale") notDeleted++;
      return true;
    });
    const done = settled.filter(Boolean).length;
    answered += done;
    // Ops are only ever added at the end, so the batch is still the head of the queue (or the queue was cleared).
    const left = await exclusive(async () => {
      const rest = (await readQueue(key)).filter((_, i) => !settled[i]);
      await writeQueue(key, rest);
      return rest.length;
    });
    // No forward progress: stop rather than hot-loop on a failing head op.
    if (done === 0 || left === 0) break;
  }
  return { answered, keptPrivate: keptPrivate.filter((k) => !deleted.has(k.op.id)), notDeleted };
}
