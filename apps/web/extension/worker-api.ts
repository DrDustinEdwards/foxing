// Foxing's API for the extension's pages. Their requests go through the worker (service-worker.ts), whose requests carry the
// reader's sign-in on foxing.app.
import { createApiClient } from "@foxing/client";
import { type ApiAnswer, askWorker } from "./messages";

const workerFetch: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  const { status, body } = await askWorker<ApiAnswer>({
    type: "api",
    method: init?.method ?? (input instanceof Request ? input.method : "GET"),
    path: `${url.pathname}${url.search}`,
    body: typeof init?.body === "string" ? init.body : undefined,
  });
  if (status === 0) throw new TypeError("Foxing could not be reached");
  return new Response(status === 204 || status === 304 ? null : body, { status });
};

export const foxingApi = createApiClient({ fetch: workerFetch });
