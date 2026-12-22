// How every Stripe request is sent: the pinned version, the restricted key, form fields for /v1 and JSON for /v2.
/** The Stripe API version every request uses, pinned so it never changes silently; the webhook endpoints in the Stripe Dashboard must use it too, since an endpoint's version decides event shape. Foxhound pins the same. */
export const STRIPE_API_VERSION = "2026-11-18.endive";

/** A request Stripe answered with an error. `refused` is Stripe saying no (4xx), which a retry will not change. */
export class StripeError extends Error {
  constructor(
    public status: number,
    public code: string | null,
    what: string,
  ) {
    super(`Stripe ${what} answered ${status}${code ? ` (${code})` : ""}.`);
    this.name = "StripeError";
  }
  get refused(): boolean {
    return this.status >= 400 && this.status < 500 && this.status !== 429 && this.status !== 409;
  }
}

export const id = encodeURIComponent;

function formFields(value: unknown, key: string, out: URLSearchParams) {
  if (value === undefined) return;
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) formFields(v, `${key}[${k}]`, out);
  } else out.append(key, String(value));
}

type CallOptions = {
  idempotencyKey?: string;
  /** Act as this connected account (https://docs.stripe.com/connect/authentication). */
  account?: string;
};

export type StripeCall = ReturnType<typeof stripeCaller>;

export function stripeCaller(secretKey: string) {
  // /v1 takes form fields; /v2 takes and answers JSON (https://docs.stripe.com/api-v2-overview).
  async function call<T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    params: Record<string, unknown> = {},
    options: CallOptions = {},
  ): Promise<T> {
    const v2 = path.startsWith("v2/");
    const fields = new URLSearchParams();
    if (!v2 || method === "GET")
      for (const [k, v] of Object.entries(params)) formFields(v, k, fields);
    const query = method === "GET" && fields.size > 0 ? `?${fields}` : "";
    const body = v2 ? JSON.stringify(params) : fields;
    const res = await fetch(`https://api.stripe.com/${v2 ? "" : "v1/"}${path}${query}`, {
      method,
      headers: {
        authorization: `Bearer ${secretKey}`,
        "stripe-version": STRIPE_API_VERSION,
        ...(v2 && method !== "GET" ? { "content-type": "application/json" } : {}),
        ...(options.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : {}),
        ...(options.account ? { "stripe-account": options.account } : {}),
      },
      ...(method === "GET" ? {} : { body }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const problem = (await res.json().catch(() => null)) as {
        error?: { code?: string };
      } | null;
      throw new StripeError(res.status, problem?.error?.code ?? null, `${method} ${path}`);
    }
    return (await res.json()) as T;
  }
  return call;
}
