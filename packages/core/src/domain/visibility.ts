import type { Db } from "../db";
import { getProfileById } from "../repositories/profiles";

/** A stored profile visibility pref (`profile`, `progress`), one reading for every view: unset is public, and any other word than "public" is not. */
export function isPublicPref(value: string | undefined | null): boolean {
  return (value ?? "public") === "public";
}

/** A private profile shows nothing of its owner's to anyone else, wherever it is asked for. */
export async function hasPublicProfile(db: Db, userId: string): Promise<boolean> {
  const owner = await getProfileById(db, userId);
  return !!owner && isPublicPref(owner.visibility?.profile);
}
