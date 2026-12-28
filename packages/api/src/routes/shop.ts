// Buying merch: no account needed. Paid orders reach Printful from Stripe's webhook (webhooks.ts).
import { shop } from "@foxing/core";
import { Hono } from "hono";
import { z } from "zod";
import { errors } from "../error";
import { parseJson } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { origin } from "./billing";

export const shopRoutes = new Hono<Env>();

const checkoutInput = z.object({
  productId: z.number().int().positive(),
  variantId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(shop.SHOP_MAX_QUANTITY),
});

shopRoutes.post("/shop/checkout", rateLimit("shop"), async (c) => {
  const settings = shop.shopSettings(c.env);
  if (!settings) throw errors.serviceUnavailable("The shop is not open yet.");
  const wanted = await parseJson(c, checkoutInput);
  const checkout = await shop.startShopCheckout(settings, wanted, origin(c));
  if (!checkout) throw errors.conflict("That item is not for sale right now.");
  return c.json(checkout);
});
