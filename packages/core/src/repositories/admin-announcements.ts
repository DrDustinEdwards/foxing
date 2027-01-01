import type { Db } from "../db";
import { notificationType } from "../enums";
import { announcements, profiles } from "../schema";
import { and, desc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";

/**
 * A notice from Foxing to one reader, or to every reader who is not suspended. One statement, so it reaches all of them or none. A type
 * push never sends is written as settled: left waiting, a broadcast would fill the push sweep for hours. Returns how many got it.
 */
export async function sendNotice(
  db: Db,
  input: { type: string; title: string; body?: string | null },
  userId?: string,
): Promise<number> {
  const now = Date.now();
  const { meta } = await db.run(sql`
    INSERT INTO notifications (id, user_id, type, title, body, is_read, pushed_at, created_at)
    SELECT lower(hex(randomblob(12))), id, ${input.type}, ${input.title}, ${input.body ?? null}, 0,
      ${notificationType.safeParse(input.type).success ? null : now}, ${now}
    FROM profiles WHERE ${userId ? eq(profiles.id, userId) : eq(profiles.isSuspended, false)}`);
  return meta.changes;
}

/** How many readers a notice to everyone reaches. */
export const countNoticeReaders = (db: Db) => db.$count(profiles, eq(profiles.isSuspended, false));

export type Announcement = typeof announcements.$inferSelect;

/** For the admin: the ones switched on first, so one still showing is never past the end of the list, then the newest. */
export async function listAnnouncements(db: Db): Promise<Announcement[]> {
  return db
    .select()
    .from(announcements)
    .orderBy(desc(announcements.isActive), desc(announcements.createdAt))
    .limit(100);
}

/** What readers are shown now: the newest active announcement of each placement, inside its dates when it has them. */
export async function activeAnnouncements(db: Db): Promise<Announcement[]> {
  const now = new Date();
  const rows = await db
    .select()
    .from(announcements)
    .where(
      and(
        eq(announcements.isActive, true),
        or(isNull(announcements.startsAt), lte(announcements.startsAt, now)),
        or(isNull(announcements.endsAt), gte(announcements.endsAt, now)),
      ),
    )
    .orderBy(desc(announcements.createdAt));
  return rows.filter((a, i) => rows.findIndex((b) => b.placement === a.placement) === i);
}

export type AnnouncementInput = {
  title: string;
  body: string;
  placement?: string;
  linkUrl?: string | null;
  linkLabel?: string | null;
  isActive?: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
};

export async function createAnnouncement(
  db: Db,
  input: AnnouncementInput,
  createdBy: string,
): Promise<string> {
  const [row] = await db
    .insert(announcements)
    .values({
      title: input.title,
      body: input.body,
      placement: input.placement ?? "banner",
      linkUrl: input.linkUrl ?? null,
      linkLabel: input.linkLabel ?? null,
      isActive: input.isActive ?? false,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      createdBy,
    })
    .returning({ id: announcements.id });
  return row.id;
}

/** The dates an announcement has now, for an edit that sends one of them. Null when there is none with that id. */
export async function announcementDates(db: Db, id: string) {
  const [row] = await db
    .select({ startsAt: announcements.startsAt, endsAt: announcements.endsAt })
    .from(announcements)
    .where(eq(announcements.id, id));
  return row ?? null;
}

export async function updateAnnouncement(
  db: Db,
  id: string,
  input: Partial<AnnouncementInput>,
): Promise<boolean> {
  const rows = await db
    .update(announcements)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(announcements.id, id))
    .returning({ id: announcements.id });
  return rows.length > 0;
}

export async function deleteAnnouncement(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .delete(announcements)
    .where(eq(announcements.id, id))
    .returning({ id: announcements.id });
  return rows.length > 0;
}
