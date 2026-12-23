// A reader's word that they are 18 or over, and what their phone's app store says of it.
import type * as W from "@foxing/types";
import { ordersRepo, profilesRepo } from "../repositories";
import type { Db } from "../db";
import { domainErrors } from "./errors";
import { type Money, closeCheckout } from "./orders";

export async function confirmAdult(db: Db, userId: string): Promise<number> {
  const profile = await profilesRepo.getProfileById(db, userId);
  if (!profile) throw domainErrors.notFound();
  if (profile.storeUnder18At) throw domainErrors.adultRequired();
  if (profile.adultConfirmedAt) return profile.adultConfirmedAt.getTime();
  const now = new Date();
  // Nothing written: the store's signal, or a second tap, got there first. What is stored is the answer.
  if (!(await profilesRepo.confirmAdult(db, userId, now))) return confirmAdult(db, userId);
  return now.getTime();
}

/**
 * The age range the phone's app store gave for the reader. Foxing keeps no age, only whether the store says under 18. A range that
 * says neither (no upper bound and a lower bound under 18) changes nothing.
 */
export async function sendAgeSignal(m: Money, userId: string, signal: W.AgeSignalInput) {
  if (!(await profilesRepo.getProfileById(m.db, userId))) throw domainErrors.notFound();
  const under18 = signal.upperBound !== null && signal.upperBound < 18;
  if (!under18 && !(signal.lowerBound !== null && signal.lowerBound >= 18)) return;
  await profilesRepo.setStoreUnder18(m.db, userId, under18, new Date());
  if (!under18) return;
  // A checkout opened before the store spoke cannot be paid now. Plus is the store's own to sell.
  for (const order of await ordersRepo.listChargeableOrders(m.db, userId))
    if (order.kind !== "plus") await closeCheckout(m, order);
}
