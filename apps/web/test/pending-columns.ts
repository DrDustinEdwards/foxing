// The video rooms' columns, which core's schema already names and no migration carries yet: they are asked for in the book clubs
// thread's one club migration (the project's contract/video-rooms.md). Until that lands, the suites add them here
// so they run against the schema the code reads. A column that is already there is left alone, so this file can go when it lands.
const PENDING_COLUMNS = [
  ["club_meetings", "kind", "TEXT NOT NULL DEFAULT 'meeting'"],
  ["club_meetings", "video_room", "INTEGER NOT NULL DEFAULT 0"],
  ["club_meetings", "room_id", "TEXT"],
  ["club_meetings", "room_opened_at", "INTEGER"],
  ["club_meetings", "room_closed_at", "INTEGER"],
  ["club_meeting_rsvps", "room_participant_id", "TEXT"],
  ["club_meeting_rsvps", "room_removed_at", "INTEGER"],
  ["profiles", "video_removed_at", "INTEGER"],
] as const;

export async function addPendingColumns(db: D1Database) {
  for (const [table, column, type] of PENDING_COLUMNS) {
    const { results } = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
    if (!results.some((c) => c.name === column))
      await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}
