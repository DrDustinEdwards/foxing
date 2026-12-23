import { useMe } from "@foxing/client";
import type { ReadCard } from "@foxing/types";
import { Platform } from "react-native";

/**
 * The country of the app store this install buys from, as three letters. Only the store's purchase library can say, and the app
 * does not carry one yet, so no country is known and every rule below answers no.
 */
const storeCountry = (): string | null => null;

/** Whether a seat's price, and the link to the read's page on the website where seats are sold, may be shown on this phone. */
export function useSeatLink(): boolean {
  const regions = useMe().data?.profile?.seatLinkRegions;
  const country = storeCountry();
  const os = Platform.OS === "ios" ? "ios" : "android";
  return !!country && !!regions?.[os].includes(country);
}

/** The reads a list may show here: all of them where a seat may be bought, else only the free ones. */
export function useJoinable<R extends ReadCard>(reads: R[]): R[] {
  const seatLink = useSeatLink();
  return seatLink ? reads : reads.filter((r) => !r.price || r.price.kind === "group");
}
