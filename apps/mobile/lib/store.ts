// The phone's app store: what a price is here, what may be shown, and the store's own library, which takes the payment. The keys are
// RevenueCat's public ones, set where the app is built. A build without its key sells nothing and shows no price.
import { useMe } from "@foxing/client";
import { money, priceWords } from "@foxing/client/read-words";
import { storePriceCents } from "@foxing/core/billing/config";
import type { ReadCard, ReadPrice } from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { Platform } from "react-native";
import Purchases, { type PurchasesStoreProduct } from "react-native-purchases";

const OS = Platform.OS === "ios" ? "ios" : "android";
const KEY =
  OS === "ios"
    ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
    : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;

export const STORE = OS === "ios" ? "apple" : "google";
export const STORE_NAME = OS === "ios" ? "the App Store" : "Google Play";
/** The same, to start a sentence. */
export const STORE_NAME_FIRST = OS === "ios" ? "The App Store" : STORE_NAME;
/** Whether this build can take a payment by its store's billing. */
export const storeSells = !!KEY;

/** Whose account the store's library is on: null before it is first opened, empty after a sign-out. */
let account: string | null = null;

/** The store's library, on this reader's account: its report of a sale names the reader by their Foxing id. */
export async function openStore(userId: string): Promise<typeof Purchases> {
  if (!KEY) throw new Error("This build has no store key.");
  if (account === null) Purchases.configure({ apiKey: KEY, appUserID: userId });
  else if (account !== userId) await Purchases.logIn(userId);
  account = userId;
  return Purchases;
}

/** At sign-out: the store's library lets go of the reader it was opened for. */
export async function closeStore(): Promise<void> {
  if (account === null) return;
  account = "";
  await Purchases.logOut();
}

function useStorefront() {
  const userId = useMe().data?.user.id;
  return useQuery({
    queryKey: ["store", "country", userId],
    enabled: storeSells && !!userId,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => (await (await openStore(userId!)).getStorefront())?.countryCode ?? null,
  });
}

/** The country of the store account on this phone, by the store's own code; null until the store has said. */
export const useStoreCountry = (): string | null => useStorefront().data ?? null;

/** Whether the read's page on the website, where a seat is paid for by card, may be linked to from this phone. */
export function useSeatLink(): boolean {
  const regions = useMe().data?.profile?.seatLinkRegions;
  const country = useStoreCountry();
  return !!country && !!regions?.[OS].includes(country);
}

/**
 * Plus's two products in this store, where it is sold in the app; null anywhere else. While the store has not said where the phone
 * is, that is not yet known: `asking`, or `failed` with `retry`.
 */
export function usePlusProducts() {
  const profile = useMe().data?.profile;
  const storefront = useStorefront();
  const country = storefront.data;
  return {
    plans:
      profile && country && profile.plusInAppRegions.includes(country)
        ? profile.plusProducts[OS]
        : null,
    asking: storefront.isLoading,
    failed: storefront.isError,
    retry: () => void storefront.refetch(),
  };
}

/** What this app sells a seat at, in cents: more than the website, since the store keeps a part. Null for what it does not sell. */
export const appCents = (price: ReadPrice | null) =>
  storeSells && price ? storePriceCents(price.cents) : null;

/** A time paid for in an app ends by itself, so it is "for a month" and never "a month". */
export const PAID_TIME = { once: "", monthly: " for a month", yearly: " for a year" };

/** The app's price before the store has been asked. Outside the US the store charges its own money, near this: its button says how much. */
export const appMoney = (cents: number, country: string | null) =>
  !country || country.startsWith("US") ? money(cents, "usd") : `about US${money(cents, "usd")}`;

/** What a seat costs on this phone, or null where that may not be said. `link` is `useSeatLink()`. */
export function priceLine(
  price: ReadPrice | null,
  link: boolean,
  country: string | null = null,
): string | null {
  if (!price) return "Free";
  const cents = appCents(price);
  if (cents !== null) return appMoney(cents, country) + PAID_TIME[price.kind];
  return link ? priceWords(price) : null;
}

/** `priceLine` for this phone. */
export function usePriceLine() {
  const link = useSeatLink();
  const country = useStoreCountry();
  return (price: ReadPrice | null) => priceLine(price, link, country);
}

/** The reads a list may show here: all of them where a seat may be bought, else only the free ones. */
export function useJoinable<R extends ReadCard>(reads: R[]): R[] {
  const line = usePriceLine();
  return reads.filter((r) => line(r.price) !== null);
}

/** Products as the store has them, each with its price in the buyer's own money. One the store does not carry is left out. */
export function useStoreProducts(ids: string[], kind: "NON_SUBSCRIPTION" | "SUBSCRIPTION") {
  const userId = useMe().data?.user.id;
  return useQuery({
    queryKey: ["store", "products", userId, ...ids],
    enabled: storeSells && !!userId && ids.length > 0,
    queryFn: async (): Promise<PurchasesStoreProduct[]> => {
      const store = await openStore(userId!);
      return store.getProducts(ids, store.PRODUCT_CATEGORY[kind]);
    },
  });
}
