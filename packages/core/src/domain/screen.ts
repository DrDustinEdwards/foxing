// The screen, beside the word filter: after assertAllowed has passed a piece of shared writing, each write path asks `screen`
// whether to hold it, saves it with the answer, and hands a held piece to the reports queue with `queueHeld`. A held piece is
// shown only to its writer until a person lets it stand or takes it down (repositories/safety.ts notHeld, release). The model
// decides nothing else. The queue tells a held piece from a member's report by its reporter: the writer, whom nobody else can be.
import type { ReportReason } from "@foxing/types";
import type { StructuredCaller } from "../companion/client";
import { type ScreenAnswer, screenWriting } from "../companion/screen";
import type { Db } from "../db";
import { getProfileById } from "../repositories/profiles";
import * as safetyRepo from "../repositories/safety";
import { domainErrors } from "./errors";

/** The longest piece the screen holds is a post or a review, 20,000 characters: the person answering reads all of it. */
const HELD_TEXT_MAX = 20_000;

export type Hold = { at: Date; reason: ReportReason };

type Writer = { userId: string; screen?: StructuredCaller | null };
type Texts = (string | null | undefined)[];

/** Whether the screen may read these words: their writer has agreed to it once, or there is nothing to send to a model. */
export async function mayScreen(db: Db, by: Writer, ...texts: Texts): Promise<boolean> {
  if (!by.screen || !texts.some((t) => t?.trim())) return true;
  return !!(await getProfileById(db, by.userId))?.shareConsentAt;
}

/**
 * Null lets the piece show at once, which is also the answer when there is no caller or the call fails. A writer who has not agreed
 * to the check is asked first (`share_consent`), and nothing is sent or saved.
 */
export async function screen(db: Db, by: Writer, ...texts: Texts): Promise<Hold | null> {
  if (!(await mayScreen(db, by, ...texts))) throw domainErrors.shareConsent();
  return held(await screenWriting(by.screen ?? null, texts));
}

const held = (answer: ScreenAnswer): Hold | null =>
  answer.hold ? { at: new Date(), reason: answer.reason } : null;

/** The same question of a private message between two adults, which is read by its own wording (companion/screen.ts). */
export async function screenMessage(
  caller: StructuredCaller | null | undefined,
  body: string,
): Promise<Hold | null> {
  return held(await screenWriting(caller ?? null, [body], "message"));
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
    reportedText: piece.text.slice(0, HELD_TEXT_MAX),
  });
}

/**
 * A held piece its writer changed. Made private, it is nobody's to hold and the question closes. Still shared, it stays held
 * and the person answering reads it as it now stands, so "let it through" never publishes words they did not see.
 */
export async function changeHeld(
  db: Db,
  writerId: string,
  type: safetyRepo.Screened,
  before: { id: string; heldAt: Date | null },
  now: { shared: boolean; text: string },
): Promise<void> {
  if (!before.heldAt) return;
  if (!now.shared) await safetyRepo.forgetHeld(db, type, before);
  else await safetyRepo.retextHeld(db, type, before.id, writerId, now.text.slice(0, HELD_TEXT_MAX));
}
