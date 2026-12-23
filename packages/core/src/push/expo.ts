// Expo push delivery. The fetch is injected (the cron sweep passes the Worker's, tests a stub); message building and ticket parsing are pure.

import { logEvent } from "@dustinedwards/site-runtime/log";
import { chunked } from "../db";

const EXPO_BATCH = 100;
const EXPO_TIMEOUT_MS = 20_000;

export type ExpoMessage = {
  to: string;
  title: string;
  body?: string;
  data?: Record<string, unknown>;
  sound: "default";
};

export type ExpoTicket = {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
};

export function buildExpoMessages(
  tokens: string[],
  content: { title: string; body?: string | null; data?: Record<string, unknown> },
): ExpoMessage[] {
  return tokens.map((to) => ({
    to,
    title: content.title,
    body: content.body ?? undefined,
    data: content.data,
    sound: "default",
  }));
}

export function deadTokensFromTickets(messages: ExpoMessage[], tickets: ExpoTicket[]): string[] {
  const dead: string[] = [];
  for (let i = 0; i < tickets.length && i < messages.length; i++) {
    const t = tickets[i];
    if (t.status === "error" && t.details?.error === "DeviceNotRegistered") {
      dead.push(messages[i].to);
    }
  }
  return dead;
}

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

/** A failed chunk yields error tickets for its messages so callers still align by index. */
export async function sendExpoPush(
  messages: ExpoMessage[],
  fetchImpl: typeof fetch,
): Promise<ExpoTicket[]> {
  const tickets: ExpoTicket[] = [];
  for (const batch of chunked(messages, EXPO_BATCH)) {
    try {
      const res = await fetchImpl(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(EXPO_TIMEOUT_MS),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: ExpoTicket[];
        errors?: { message?: string }[];
      } | null;
      const data = json?.data ?? [];
      const refused = `Expo answered ${res.status}: ${json?.errors?.[0]?.message ?? "no ticket"}`;
      // Pad/truncate to the batch length so index alignment holds even on a short reply.
      for (let i = 0; i < batch.length; i++) {
        tickets.push(data[i] ?? { status: "error", message: refused });
      }
    } catch (err) {
      for (const _m of batch) {
        tickets.push({
          status: "error",
          message: err instanceof Error ? err.message : "send_failed",
        });
      }
    }
  }
  return tickets;
}

const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
/** Expo's ceiling on ticket ids in one receipts request. */
export const EXPO_RECEIPT_BATCH = 1000;

export type ExpoReceipt = {
  status: "ok" | "error";
  message?: string;
  details?: { error?: string };
};

/** Receipts by ticket id. A ticket Expo has no receipt for yet is absent; a failed request yields none, so its tickets are asked for again. */
export async function fetchExpoReceipts(
  ticketIds: string[],
  fetchImpl: typeof fetch,
): Promise<Record<string, ExpoReceipt>> {
  const receipts: Record<string, ExpoReceipt> = {};
  for (const ids of chunked(ticketIds, EXPO_RECEIPT_BATCH)) {
    try {
      const res = await fetchImpl(EXPO_RECEIPTS_URL, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ ids }),
        signal: AbortSignal.timeout(EXPO_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Expo answered ${res.status}`);
      const json = (await res.json().catch(() => null)) as {
        data?: Record<string, ExpoReceipt>;
      } | null;
      Object.assign(receipts, json?.data ?? {});
    } catch (err) {
      // Left for the next sweep.
      logEvent("push_receipts_failed", { error: err }, { level: "error" });
    }
  }
  return receipts;
}
