// The screen, beside the word filter: after assertAllowed has passed a piece of shared writing, each write path asks `screen`
// whether to hold it, saves it with the answer, and hands a held piece to the reports queue with `queueHeld`. A held piece is
// shown only to its writer until a person lets it stand or takes it down (repositories/safety.ts notHeld, release). The model
// decides nothing else. The queue tells a held piece from a member's report by its reporter: the writer, whom nobody else can be.
import type { ReportReason } from "@foxing/types";
import type { StructuredCaller } from "../companion/client";
import { screenWriting } from "../companion/screen";
import type { Db } from "../db";
import * as safetyRepo from "../repositories/safety";

export type Hold = { at: Date; reason: ReportReason };

/** Null lets the piece show at once, which is also the answer when there is no caller or the call fails. */
export async function screen(
  caller: StructuredCaller | null | undefined,
  ...texts: (string | null | undefined)[]
): Promise<Hold | null> {
  const answer = await screenWriting(caller ?? null, ...texts);
  return answer.hold ? { at: new Date(), reason: answer.reason } : null;
}

export async function queueHeld(
  db: Db,
  writerId: string,
  hold: Hold | null,
  piece: { type: safetyRepo.Screened; id: string; readId: string | null; text: string },
): Promise<void> {
  if (!hold) return;
  await safetyRepo.createReport(db, {
    reporterId: writerId,
    reportedUserId: writerId,
    targetType: piece.type,
    targetId: piece.id,
    reason: hold.reason,
    clubId: piece.readId,
    reportedText: piece.text.slice(0, 5000),
  });
}
