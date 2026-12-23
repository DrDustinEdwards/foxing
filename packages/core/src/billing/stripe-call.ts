// How every Stripe request is sent: the pinned version, the restricted key, form fields for /v1 and JSON for /v2.
/** The Stripe API version every request uses, pinned so it never changes silently; the webhook endpoints in the Stripe Dashboard must use it too, since an endpoint's version decides event shape. Foxhound pins the same. */
export const STRIPE_API_VERSION = "2026-11-18.endive";

/**
 * A request Stripe answered with an error. `refused` is Stripe saying no to this request (4xx), which a retry will not change; a
 * key that is wrong or lacks the right (401, 403) is a failure, never that. Its fields are not
 * named `status` and `code`: the API answers a thrown error that has those as the error says, and what Stripe told Foxing (a 401 for
 * a bad key, say) is never what Foxing should tell a reader. Uncaught, this is a logged 500.
 */
export class StripeError extends Error {
  // Plain fields, not constructor parameter properties: Node runs this file as it is (scripts/stripe-sandbox-run.mjs).
  httpStatus: number;
  stripeCode: string | null;
  /** Stripe's error type, such as `idempotency_error`. */
  stripeType: string | null;
  /** Which field Stripe would not take. Its names are ours, never a person's words. */
  param: string | null;
  constructor(
    httpStatus: number,
    stripeCode: string | null,
    what: string,
    stripeType: string | null = null,
    param: string | null = null,
  ) {
    const why = [stripeCode ?? stripeType, param && `param ${param}`].filter(Boolean).join(", ");
    super(`Stripe ${what} answered ${httpStatus}${why ? ` (${why})` : ""}.`);
    this.name = "StripeError";
    this.httpStatus = httpStatus;
    this.stripeCode = stripeCode;
    this.stripeType = stripeType;
    this.param = param;
  }
  /** Not a no: a key used before with other parameters means the first request went through (https://docs.stripe.com/api/idempotent_requests). */
  get refused(): boolean {
    const s = this.httpStatus;
    if (s === 401 || s === 403 || s === 409 || s === 429) return false;
    return s >= 400 && s < 500 && this.stripeType !== "idempotency_error";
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
        error?: { code?: string; type?: string; param?: string };
      } | null;
      const { code = null, type = null, param = null } = problem?.error ?? {};
      throw new StripeError(res.status, code, `${method} ${path}`, type, param);
    }
    return (await res.json()) as T;
  }
  return call;
}
