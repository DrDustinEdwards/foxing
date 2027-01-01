// A reader's profile, preferences and Stripe customer. The email is on the Better Auth user row.
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { type Db, inList, likeContains } from "../db";
import { profiles } from "../schema";
import type { UpdateMeInput } from "../validators/profile";

export type Profile = typeof profiles.$inferSelect;
/** A signed-in reader's profile; `isAdmin` is the admin list's answer (isAdminEmail), never a stored column. */
export type SignedInProfile = Profile & { isAdmin: boolean };
export type NewProfile = typeof profiles.$inferInsert;

export type ProfileSummary = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
};

export const SUMMARY = {
  id: profiles.id,
  username: profiles.username,
  displayName: profiles.displayName,
  avatarUrl: profiles.avatarUrl,
};

export async function getProfileById(db: Db, userId: string): Promise<Profile | null> {
  const rows = await db.select().from(profiles).where(eq(profiles.id, userId)).limit(1);
  return rows[0] ?? null;
}

/** The genres each of these people chose, one entry a person. */
export async function listFavoriteGenres(db: Db, userIds: string[]): Promise<unknown[]> {
  const rows = await db
    .select({ genres: profiles.favoriteGenres })
    .from(profiles)
    .where(inList(profiles.id, userIds));
  return rows.map((r) => r.genres);
}

export async function getProfileByUsername(db: Db, username: string): Promise<Profile | null> {
  const rows = await db.select().from(profiles).where(eq(profiles.username, username)).limit(1);
  return rows[0] ?? null;
}

export async function getProfileSummaries(
  db: Db,
  ids: string[],
): Promise<Map<string, ProfileSummary>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select(SUMMARY)
    .from(profiles)
    .where(inList(profiles.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, r]));
}

/** PUBLIC profiles only, and no suspended one (null visibility defaults to public), so it is safe on the anonymous, edge-cached suggest endpoint. */
export async function searchProfiles(db: Db, query: string, limit = 4): Promise<ProfileSummary[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  return db
    .select(SUMMARY)
    .from(profiles)
    .where(
      and(
        eq(profiles.isSuspended, false),
        or(likeContains(profiles.username, q), likeContains(profiles.displayName, q)),
        sql`coalesce(json_extract(${profiles.visibility}, '$.profile'), 'public') = 'public'`,
      ),
    )
    .orderBy(profiles.username)
    .limit(limit);
}

export async function createProfile(db: Db, values: NewProfile): Promise<Profile> {
  const [row] = await db.insert(profiles).values(values).returning();
  return row;
}

export async function updateProfile(
  db: Db,
  userId: string,
  patch: UpdateMeInput,
): Promise<Profile | null> {
  const [row] = await db
    .update(profiles)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(profiles.id, userId))
    .returning();
  return row ?? null;
}

/** Write only: callers check uniqueness first (getProfileByUsername). */
export async function updateUsername(
  db: Db,
  userId: string,
  username: string,
): Promise<Profile | null> {
  const [row] = await db
    .update(profiles)
    .set({ username, updatedAt: new Date() })
    .where(eq(profiles.id, userId))
    .returning();
  return row ?? null;
}

export async function getProfileByStripeCustomerId(
  db: Db,
  stripeCustomerId: string,
): Promise<Profile | null> {
  const rows = await db
    .select()
    .from(profiles)
    .where(eq(profiles.stripeCustomerId, stripeCustomerId))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Links the reader to a Stripe customer, once. A reader who already has a customer keeps it: a later checkout's customer must not
 * replace the one whose subscription is billing.
 */
export function linkStripeCustomerStmt(db: Db, userId: string, stripeCustomerId: string) {
  return db
    .update(profiles)
    .set({ stripeCustomerId, updatedAt: new Date() })
    .where(and(eq(profiles.id, userId), isNull(profiles.stripeCustomerId)));
}

/** The reader's customer was deleted at Stripe: the next thing they buy makes a new one. */
export async function unlinkStripeCustomer(db: Db, stripeCustomerId: string) {
  await db
    .update(profiles)
    .set({ stripeCustomerId: null, updatedAt: new Date() })
    .where(eq(profiles.stripeCustomerId, stripeCustomerId));
}

/** "I am 18 or older", said once and kept. Never while the reader's app store says they are under 18. */
export async function confirmAdult(db: Db, userId: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(profiles)
    .set({ adultConfirmedAt: now, updatedAt: now })
    .where(
      and(
        eq(profiles.id, userId),
        isNull(profiles.adultConfirmedAt),
        isNull(profiles.storeUnder18At),
      ),
    )
    .returning({ id: profiles.id });
  return rows.length > 0;
}

/**
 * What the reader's app store says of their age: under 18 is kept as the one fact, and takes back an earlier "I am 18 or older";
 * 18 or over clears it, and the reader confirms again.
 */
export async function setStoreUnder18(db: Db, userId: string, under18: boolean, now: Date) {
  await db
    .update(profiles)
    .set(
      under18
        ? { storeUnder18At: now, adultConfirmedAt: null, updatedAt: now }
        : { storeUnder18At: null, updatedAt: now },
    )
    .where(
      and(
        eq(profiles.id, userId),
        under18 ? isNull(profiles.storeUnder18At) : isNotNull(profiles.storeUnder18At),
      ),
    );
}

export async function setNotificationPrefs(
  db: Db,
  userId: string,
  prefs: Profile["notificationPrefs"],
): Promise<void> {
  await db
    .update(profiles)
    .set({ notificationPrefs: prefs, updatedAt: new Date() })
    .where(eq(profiles.id, userId));
}

/** Merged into what is stored, so a switch turned on one device does not put back another turned elsewhere. */
export async function setVisibilityPrefs(
  db: Db,
  userId: string,
  prefs: NonNullable<Profile["visibility"]>,
): Promise<void> {
  await db
    .update(profiles)
    .set({
      visibility: sql`json_patch(coalesce(${profiles.visibility}, '{}'), ${JSON.stringify(prefs)})`,
      updatedAt: new Date(),
    })
    .where(eq(profiles.id, userId));
}

/** The reader's one-time yes to the companion sending their text to Anthropic. The first yes is kept. */
export async function recordAiConsent(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<void> {
  await db
    .update(profiles)
    .set({ aiConsentAt: now })
    .where(and(eq(profiles.id, userId), isNull(profiles.aiConsentAt)));
}

/** The reader's one-time yes to an AI model reading what they share before others see it. The first yes is kept. */
export async function recordShareConsent(db: Db, userId: string): Promise<void> {
  await db
    .update(profiles)
    .set({ shareConsentAt: new Date() })
    .where(and(eq(profiles.id, userId), isNull(profiles.shareConsentAt)));
}
