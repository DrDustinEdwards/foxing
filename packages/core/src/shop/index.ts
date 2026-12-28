// The merch shop: Printful prints and ships, Stripe takes the money. Foxing stores no order of its own: Stripe has the payment
// and Printful the parcel, joined by an external_id made from the checkout session.
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { stripeCaller } from "../billing/stripe-call";

/** A Printful product named "Adventure: Sectional chart tee" is on the Adventure shelf as "Sectional chart tee". */
export const SHOP_THEMES = [
  { slug: "romance", name: "Romance", blurb: "For slow burns and last pages." },
  { slug: "horror", name: "Horror", blurb: "Read it with the lights on." },
  { slug: "fantasy", name: "Fantasy", blurb: "Maps, magic, and one more chapter." },
  { slug: "mystery", name: "Mystery", blurb: "Clues, lamps, and locked rooms." },
  { slug: "adventure", name: "Adventure", blurb: "Far places and narrow escapes." },
] as const;

/** One flat price per order, United States only. */
export const SHOP_SHIPPING_CENTS = 599;
export const SHOP_MAX_QUANTITY = 10;

export type ShopProduct = { id: number; name: string; theme: string | null; image: string | null };
export type ShopVariant = { id: number; label: string; priceCents: number; image: string | null };

type SyncProduct = { id: number; name: string; thumbnail_url: string | null; is_ignored?: boolean };
type SyncVariant = {
  id: number;
  name: string;
  size?: string | null;
  color?: string | null;
  retail_price: string | null;
  currency: string;
  availability_status?: string;
  is_ignored?: boolean;
  files?: { type?: string; preview_url?: string | null }[];
};

class PrintfulError extends Error {
  constructor(
    public httpStatus: number,
    what: string,
  ) {
    super(`Printful ${what} answered ${httpStatus}.`);
    this.name = "PrintfulError";
  }
}

async function printful<T>(
  token: string,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`https://api.printful.com/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new PrintfulError(res.status, `${method} ${path}`);
  return ((await res.json()) as { result: T }).result;
}

/** Null for a product id Printful does not have. */
const orNull = <T>(found: Promise<T>): Promise<T | null> =>
  found.catch((error: unknown) => {
    if (error instanceof PrintfulError && error.httpStatus === 404) return null;
    throw error;
  });

function shelved(p: SyncProduct): ShopProduct {
  const [prefix, ...rest] = p.name.split(":");
  const theme = SHOP_THEMES.find((t) => t.name.toLowerCase() === prefix.trim().toLowerCase());
  return {
    id: p.id,
    name: theme && rest.length > 0 ? rest.join(":").trim() : p.name,
    theme: theme?.slug ?? null,
    image: p.thumbnail_url,
  };
}

export async function listProducts(token: string): Promise<ShopProduct[]> {
  const found: SyncProduct[] = [];
  // 100 is Printful's largest page (https://developers.printful.com/docs/#section/Paging).
  for (let page = 100; page === 100;) {
    const next = await printful<SyncProduct[]>(
      token,
      "GET",
      `store/products?limit=100&offset=${found.length}`,
    );
    found.push(...next);
    page = next.length;
  }
  return found.filter((p) => !p.is_ignored).map(shelved);
}

/** A price Foxing can charge, or null: no price set in Printful, not in dollars, or not on sale. */
function sellable(v: SyncVariant): ShopVariant | null {
  const priceCents = Math.round(Number(v.retail_price) * 100);
  if (v.is_ignored || v.currency !== "USD" || !(priceCents > 0)) return null;
  if (v.availability_status && v.availability_status !== "active") return null;
  return {
    id: v.id,
    label: [v.color, v.size].filter(Boolean).join(", ") || v.name,
    priceCents,
    image: v.files?.find((f) => f.type === "preview")?.preview_url ?? null,
  };
}

export async function getProduct(
  token: string,
  productId: number,
): Promise<(ShopProduct & { variants: ShopVariant[] }) | null> {
  const found = await orNull(
    printful<{ sync_product: SyncProduct; sync_variants: SyncVariant[] }>(
      token,
      "GET",
      `store/products/${productId}`,
    ),
  );
  if (!found || found.sync_product.is_ignored) return null;
  return {
    ...shelved(found.sync_product),
    variants: found.sync_variants.map(sellable).filter((v) => v !== null),
  };
}

export type ShopSettings = { printfulToken: string; stripeSecretKey: string; tax: boolean };

/** The shop is open once Printful's token and Stripe's two secrets are set; until then its pages do not exist. */
export function shopSettings(env: {
  PRINTFUL_TOKEN?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_TAX?: string;
}): ShopSettings | null {
  const { PRINTFUL_TOKEN, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } = env;
  if (!PRINTFUL_TOKEN || !STRIPE_SECRET_KEY || !STRIPE_WEBHOOK_SECRET) return null;
  // Stripe refuses a checkout that asks for tax before Stripe Tax is set up (billing/config.ts).
  const tax = env.STRIPE_TAX === "on";
  return { printfulToken: PRINTFUL_TOKEN, stripeSecretKey: STRIPE_SECRET_KEY, tax };
}

/** Sends the buyer to Stripe. The price is read from Printful here, never taken from the caller. Null: not for sale. */
export async function startShopCheckout(
  settings: ShopSettings,
  wanted: { productId: number; variantId: number; quantity: number },
  origin: string,
): Promise<{ url: string } | null> {
  const product = await getProduct(settings.printfulToken, wanted.productId);
  const variant = product?.variants.find((v) => v.id === wanted.variantId);
  if (!product || !variant) return null;
  const session = await stripeCaller(settings.stripeSecretKey)<{ url: string }>(
    "POST",
    "checkout/sessions",
    {
      mode: "payment",
      // Stripe removed `payment_method_types` from Checkout in the pinned version and answers 400 to it.
      allowed_payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: variant.priceCents,
            tax_behavior: "exclusive",
            // Physical goods (https://docs.stripe.com/tax/tax-codes).
            product_data: { name: `${product.name} (${variant.label})`, tax_code: "txcd_99999999" },
          },
          quantity: wanted.quantity,
        },
      ],
      shipping_address_collection: { allowed_countries: ["US"] },
      shipping_options: [
        {
          shipping_rate_data: {
            type: "fixed_amount",
            display_name: "Standard shipping",
            tax_behavior: "exclusive",
            tax_code: "txcd_92010001",
            fixed_amount: { amount: SHOP_SHIPPING_CENTS, currency: "usd" },
          },
        },
      ],
      ...(settings.tax && { automatic_tax: { enabled: true } }),
      metadata: { shop_variant: variant.id, shop_quantity: wanted.quantity },
      success_url: `${origin}/shop/thanks`,
      cancel_url: `${origin}/shop/item/${product.id}`,
    },
  );
  return { url: session.url };
}

type ShopSession = {
  id?: unknown;
  payment_status?: unknown;
  livemode?: unknown;
  metadata?: Record<string, string> | null;
  customer_details?: { email?: string | null } | null;
  collected_information?: {
    shipping_details?: { name?: string; address?: Record<string, string | null> } | null;
  } | null;
};

/**
 * True for a Stripe event about a shop checkout session of Foxing's own: nothing a leader's connected account sends is an order to
 * make and post, here as in billing/webhook.ts. A refund or a dispute of a shop payment names no session and goes to
 * order-events.ts, which has no order for it: a refund there changes nothing, and a dispute is logged for a person.
 */
export function isShopEvent(event: {
  type: string;
  object: Record<string, unknown>;
  account?: string | null;
}): boolean {
  return (
    !event.account &&
    event.type.startsWith("checkout.session.") &&
    !!(event.object as ShopSession).metadata?.shop_variant
  );
}

function refuseFailed(external: string, order: { status?: string }): void {
  if (order.status === "failed") {
    throw new Error(`Printful order ${external} failed. Fix and resubmit it in Printful.`);
  }
}

/**
 * Orders the paid goods from Printful. Safe to run again for the same session: an order already there is only confirmed if it
 * is still a draft. A failure throws, so Stripe sends the event again, and so does an order Printful marked failed: it stays
 * an error until someone fixes it in Printful. A canceled order was canceled on purpose and is left alone. A test-mode
 * checkout leaves a draft, which Printful neither charges nor ships. An order Printful refuses (the goods sold out since) is logged
 * for a person, who refunds it in Stripe or fixes it in Printful before Stripe stops sending the event.
 */
export async function fulfill(token: string, object: Record<string, unknown>): Promise<void> {
  const session = object as ShopSession;
  if (typeof session.id !== "string" || session.payment_status !== "paid") return;
  // Printful takes at most 32 characters (https://developers.printful.com/docs/).
  const external = (await sha256Hex(session.id)).slice(0, 32);
  const confirm = session.livemode !== false;
  const already = await orNull(printful<{ status: string }>(token, "GET", `orders/@${external}`));
  if (already) {
    if (already.status === "draft" && confirm)
      await printful(token, "POST", `orders/@${external}/confirm`);
    else refuseFailed(external, already);
    return;
  }
  const shipping = session.collected_information?.shipping_details;
  const address = shipping?.address;
  if (!address) throw new Error(`Shop checkout ${session.id} has no shipping address.`);
  const order = {
    external_id: external,
    recipient: {
      name: shipping.name,
      address1: address.line1,
      address2: address.line2 ?? undefined,
      city: address.city,
      state_code: address.state,
      country_code: address.country,
      zip: address.postal_code,
      email: session.customer_details?.email ?? undefined,
    },
    items: [
      {
        sync_variant_id: Number(session.metadata?.shop_variant),
        quantity: Number(session.metadata?.shop_quantity),
      },
    ],
  };
  const placed = await printful<{ status?: string }>(
    token,
    "POST",
    `orders?confirm=${confirm}`,
    order,
  ).catch((error: unknown) => {
    if (error instanceof PrintfulError && error.httpStatus < 500 && error.httpStatus !== 429)
      logEvent("shop_order_refused", { sessionId: session.id, external }, { level: "error" });
    throw error;
  });
  refuseFailed(external, placed);
}
