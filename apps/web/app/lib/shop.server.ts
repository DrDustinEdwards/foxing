import { shop } from "@foxing/core";
import type { RouterContextProvider } from "react-router";
import { cloudflareContext } from "~/context";

/** The shop's settings, or 404: a closed shop has no pages. */
export function openShop(context: Readonly<RouterContextProvider>) {
  const settings = shop.shopSettings(context.get(cloudflareContext).env);
  if (!settings) throw new Response("Not found", { status: 404 });
  return settings;
}
