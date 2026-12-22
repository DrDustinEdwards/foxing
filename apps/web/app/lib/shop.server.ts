import { shop } from "@foxing/core";
import { data, type RouterContextProvider } from "react-router";
import { cloudflareContext } from "~/context";

/** The shop's settings, or 404: a closed shop has no pages. */
export function openShop(context: Readonly<RouterContextProvider>) {
  const settings = shop.shopSettings(context.get(cloudflareContext).env);
  if (!settings) throw data(null, { status: 404 });
  return settings;
}

export const price = (cents: number) => `$${(cents / 100).toFixed(2)}`;
