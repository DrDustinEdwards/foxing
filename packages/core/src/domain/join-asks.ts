// What a read or club asks of a person who joins or is let in: its rules and the leader's questions (seats.ts).
import type { JoinReadInput } from "@foxing/types";
import type * as W from "@foxing/types";
import type { Db } from "../db";
import * as clubsRepo from "../repositories/clubs";
import { blockedWithLeaders } from "../repositories/safety";
import { domainErrors } from "./errors";
import * as membership from "./membership";
import { assertAllowed } from "./word-filter";

type Seat = clubsRepo.ClubMember;
type Read = clubsRepo.Club;

/**
 * What a read or club asks of a person who joins: its rules agreed to, and an answer to each of the leader's questions. A person who
 * agreed before (they left and came back) is not asked to agree again.
 */
export function answersTo(read: Read, input: JoinReadInput, existing: Seat | null) {
  if (read.rules && !input.agreeRules && !existing?.rulesAgreedAt)
    throw domainErrors.validation("Agree to the rules to join.");
  const questions = read.joinQuestions ?? [];
  const answers = questions.map((_, i) => input.answers?.[i]?.trim() ?? "");
  if (answers.some((answer) => !answer))
    throw domainErrors.validation("Answer the leader's questions to join.");
  assertAllowed(...answers);
  return {
    ...(questions.length > 0 && { joinAnswers: answers }),
    ...(read.rules && input.agreeRules && { rulesAgreedAt: new Date() }),
  };
}

/** GET /reads/:id/joining: the rules and questions, for anyone who could join, and the welcome for a person with a seat. */
export async function joinAsks(
  db: Db,
  idOrSlug: string,
  viewerId: string,
  code?: string,
): Promise<W.JoinAsks> {
  const read =
    (await clubsRepo.getClubById(db, idOrSlug)) ?? (await clubsRepo.getClubBySlug(db, idOrSlug));
  const seat = read && (await clubsRepo.getMembership(db, read.id, viewerId));
  const hidden =
    !read?.publishedAt ||
    read.isForum ||
    seat?.status === "banned" ||
    (read.visibility === "private" && !seat && code !== read.joinCode);
  if (hidden || (await blockedWithLeaders(db, viewerId, read.id)))
    throw domainErrors.notFound("Read not found.");
  return {
    rules: read.rules,
    questions: read.joinQuestions ?? [],
    welcome: membership.isActiveMember(seat?.status) ? read.welcome : null,
  };
}
