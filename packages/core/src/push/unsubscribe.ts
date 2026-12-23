// The unsubscribe link in every notification email: a signed token naming the reader and one category, good until the key changes.
// Using it turns off that category's email copies and leaves push and the in-app list as they are.
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { readSignedToken, signToken } from "@dustinedwards/site-runtime/signed-token";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db";
import { PUSH_CATEGORIES, type PushCategory } from "../domain/push";
import { profiles } from "../schema";

/** The Worker's EMAIL_LINK_SECRET as the hex key signed tokens take. */
const linkKey = (secret: string) => sha256Hex(secret);

export async function unsubscribeToken(
  secret: string,
  userId: string,
  category: PushCategory,
): Promise<string> {
  return signToken([await linkKey(secret)], { u: userId, c: category });
}

export async function readUnsubscribeToken(
  secret: string,
  token: string,
): Promise<{ userId: string; category: PushCategory } | null> {
  const payload = await readSignedToken([await linkKey(secret)], token);
  const category = PUSH_CATEGORIES.find((c) => c === payload?.c);
  return typeof payload?.u === "string" && category ? { userId: payload.u, category } : null;
}

/** Turns one category's email copies off or back on. False when the account is gone. */
export async function setEmailCategory(
  db: Db,
  userId: string,
  category: PushCategory,
  on: boolean,
): Promise<boolean> {
  // One key in SQL, so a change to the others made at the same moment is kept.
  const rows = await db
    .update(profiles)
    .set({
      notificationPrefs: sql`json_set(coalesce(${profiles.notificationPrefs}, '{}'), ${`$.emailCategories.${category}`}, json(${String(on)}))`,
      updatedAt: new Date(),
    })
    .where(eq(profiles.id, userId))
    .returning({ id: profiles.id });
  return rows.length > 0;
}
