// The one /api/v1 transport for web and mobile. Every failure becomes an ApiError whose message is fit to show the reader as-is; nothing is swallowed.
import { readSse } from "capsomer/behavior/sse";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const OFFLINE_MESSAGE = "Could not reach the server. Check your connection and try again.";

/** Shows SHARE_CONSENT (sharing.ts) and answers whether the reader agreed. */
export type AskToShare = (privately: boolean) => Promise<boolean>;

const SAVED_FOR_ONESELF = /^\/(annotations|diary)(\/[^/]+)?$/;

/** The same write kept for its writer alone, or null when it is something only others read: a post, or an answer to a note. */
function privateWrite(path: string, body: unknown): Record<string, unknown> | null {
  if (!SAVED_FOR_ONESELF.test(path) || !body || typeof body !== "object" || "parentId" in body)
    return null;
  const { readId: _, ...rest } = body as Record<string, unknown>;
  return { ...rest, visibility: "private" };
}

interface ApiClientOptions {
  baseUrl?: string;
  headers?: () => Record<string, string> | Promise<Record<string, string>>;
  fetch?: typeof fetch;
  credentials?: RequestCredentials;
  openSocket?: (url: string) => WebSocket;
  /** Asks the reader's one-time yes before their first shared writing. Without it the refusal is shown like any other. */
  askToShare?: AskToShare;
}

// A Blob (an uploaded EPUB, a picture) is sent as it is, under its own type; anything else is JSON.
type Body = Record<string, unknown> | unknown[] | Blob | undefined;

/** Told by its method: the phone's files have a Blob's methods without being one. */
const isBlob = (body: Body): body is Blob => !!body && "arrayBuffer" in body;

export function createApiClient(opts: ApiClientOptions = {}) {
  const base = `${opts.baseUrl ?? ""}/api/v1`;
  const doFetch = opts.fetch ?? ((input, init) => fetch(input, init));

  async function send(
    method: string,
    path: string,
    body?: Body,
    signal?: AbortSignal,
    accept = "application/json",
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: accept };
    const raw = isBlob(body);
    const sent = raw ? body : JSON.stringify(body);
    if (body !== undefined)
      headers["Content-Type"] = raw ? body.type || "application/octet-stream" : "application/json";
    Object.assign(headers, await opts.headers?.());

    try {
      return await doFetch(`${base}${path}`, {
        method,
        headers,
        body: sent,
        // A small write outlives the page it was made on: the last one is sent as the tab closes. Browsers cap what they keep at 64 KB.
        keepalive: typeof sent === "string" && sent.length < 8000,
        credentials: opts.credentials,
        signal,
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new ApiError(0, "network", OFFLINE_MESSAGE);
    }
  }

  async function request<T>(
    method: string,
    path: string,
    body?: Body,
    signal?: AbortSignal,
  ): Promise<T> {
    const res = await send(method, path, body, signal);
    const text = await res.text().catch(() => null);
    const data = parsed(text);
    if (!res.ok) throw problemError(res.status, data);
    // A body-less success (204) is still a success: callers test the result for truth.
    if (text === "") return {} as T;
    // A captive portal's page, or an answer cut off on its way: whether the write was kept is not known.
    if (data === undefined)
      throw new ApiError(res.status, "http_error", "The answer did not arrive whole. Try again.");
    return data as T;
  }

  // Two writes refused at once ask once.
  let asking: Promise<boolean> | null = null;

  /** A write; the first one that shares something asks its writer first, then is sent again as they answered. */
  async function write<T>(
    method: string,
    path: string,
    body?: Body,
    signal?: AbortSignal,
  ): Promise<T> {
    try {
      return await request<T>(method, path, body, signal);
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "share_consent" && opts.askToShare)) throw err;
      const alone = privateWrite(path, body);
      asking ??= opts.askToShare(!!alone).finally(() => {
        asking = null;
      });
      if (await asking) {
        await request("POST", "/me/share-consent", {});
        return request<T>(method, path, body, signal);
      }
      if (alone) return request<T>(method, path, alone, signal);
      throw new ApiError(
        err.status,
        err.code,
        "You have not agreed to the check, so nothing was shared.",
      );
    }
  }

  async function stream(
    path: string,
    body: Body,
    onEvent: (event: string, data: string) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await send("POST", path, body, signal, "text/event-stream");
    if (!res.ok || !res.body) {
      throw problemError(res.status, await res.json().catch(() => null));
    }
    await readSse(res.body, (e) => onEvent(e.event, e.data), signal);
    // readSse stops quietly on an abort; the callers count an aborted stream as a rejection.
    signal?.throwIfAborted();
  }

  return {
    get: <T>(path: string, signal?: AbortSignal) => request<T>("GET", path, undefined, signal),
    post: <T>(path: string, body: Body = {}, signal?: AbortSignal) =>
      write<T>("POST", path, body, signal),
    put: <T>(path: string, body?: Body) => write<T>("PUT", path, body),
    patch: <T>(path: string, body: Body) => write<T>("PATCH", path, body),
    delete: <T>(path: string, body?: Body) => request<T>("DELETE", path, body),
    /** An answer that is a file (a CSV, a book), not JSON. */
    file: async (method: "GET" | "POST", path: string): Promise<Response> => {
      const res = await send(method, path, method === "POST" ? {} : undefined);
      if (!res.ok) throw problemError(res.status, await res.json().catch(() => null));
      return res;
    },
    stream,
    socket: (path: string): WebSocket => {
      const origin = opts.baseUrl || globalThis.location.origin;
      const url = `${origin.replace(/^http/, "ws")}/api/v1${path}`;
      return opts.openSocket ? opts.openSocket(url) : new WebSocket(url);
    },
  };
}

/** An answer's JSON; undefined when it is not JSON. */
function parsed(text: string | null): unknown {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return undefined;
  }
}

/** An API address: path`/reads/${id}/join`. Every value is encoded, so an id or a code from a link stays one segment. */
export const path = (parts: TemplateStringsArray, ...values: (string | number)[]) =>
  String.raw({ raw: parts }, ...values.map(encodeURIComponent));

export type ApiClient = ReturnType<typeof createApiClient>;

/** A query string; what is empty or false is left out. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const entries = Object.entries(params).filter(
    (e): e is [string, string | number | boolean] =>
      e[1] !== undefined && e[1] !== null && e[1] !== "" && e[1] !== false,
  );
  if (entries.length === 0) return "";
  return `?${entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&")}`;
}

export function writeErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (!(error instanceof ApiError)) return "Could not save. Try again.";
  if (error.status === 0) return "Could not save. Check your connection and try again.";
  return `Could not save: ${error.message}`;
}

export function failedRequestMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiError) return error.message;
  return OFFLINE_MESSAGE;
}

/** The API's refusal as an ApiError, read from RFC 9457 problem details (`code`, `detail`, extension members as `details`). */
function problemError(status: number, body: unknown): ApiError {
  const fallback = `Request failed (${status}). Try again.`;
  if (!body || typeof body !== "object" || Array.isArray(body))
    return new ApiError(status, "http_error", fallback);
  const {
    type: _t,
    title: _ti,
    status: _s,
    instance: _i,
    code,
    detail,
    ...extensions
  } = body as Record<string, unknown>;
  return new ApiError(
    status,
    typeof code === "string" && code ? code : "http_error",
    typeof detail === "string" && detail ? detail : fallback,
    Object.keys(extensions).length ? extensions : undefined,
  );
}
