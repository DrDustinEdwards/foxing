import { readBilling } from "@foxing/api";
import { createDb, views } from "@foxing/core";
import type { ReadSeatPage } from "@foxing/types";
import { affiliateConfig } from "./loader.server";
import { requireProfile } from "./profile.server";

export type LeaderPage = ReadSeatPage & { leading: NonNullable<ReadSeatPage["leading"]> };

/** The read as its leader or a co-leader sees it, with each chapter's intro to edit. Anyone else gets "not found". */
export async function loadLeaderPage(env: Env, request: Request, idOrSlug: string) {
  const { user } = await requireProfile(env, request);
  const db = createDb(env.DB);
  const page = await views.readPage(db, idOrSlug, user.id, {
    billing: readBilling,
    affiliate: affiliateConfig(env),
  });
  if (page?.view !== "seat" || !page.leading) throw new Response("Not found", { status: 404 });
  const intros = await views.readIntros(db, page.read.id);
  return {
    page: page as LeaderPage,
    intros: Object.fromEntries([...intros].filter(([, intro]) => intro)) as Record<string, string>,
    isLeader: page.seat.role === "owner",
    viewerId: user.id,
  };
}
