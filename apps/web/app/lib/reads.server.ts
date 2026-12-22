import { billing, createDb, type Db, seatBilling, views } from "@foxing/core";
import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import type { ReadSeatPage } from "@foxing/types";
import { affiliateConfig } from "./loader.server";
import { requireProfile } from "./profile.server";

export type LeaderPage = ReadSeatPage & { leading: NonNullable<ReadSeatPage["leading"]> };

/** A read's page only asks whether its leader can be paid, which is read from Foxing's own rows: no call to Stripe. */
export const pageBilling = (env: Env, db: Db) =>
  seatBilling({ db, client: billing.notConfiguredBilling() }, (email) => isAdminEmail(env, email));

/** The read as its leader or a co-leader sees it, with each chapter's intro to edit. Anyone else gets "not found". */
export async function loadLeaderPage(env: Env, request: Request, idOrSlug: string) {
  const { user } = await requireProfile(env, request);
  const db = createDb(env.DB);
  const page = await views.readPage(db, idOrSlug, user.id, {
    billing: pageBilling(env, db),
    affiliate: affiliateConfig(env),
  });
  if (page?.view !== "seat" || !page.leading) throw new Response("Not found", { status: 404 });
  const intros = await views.readIntros(db, page.read.id);
  return {
    page: page as LeaderPage,
    intros: Object.fromEntries([...intros].filter(([, intro]) => intro)) as Record<string, string>,
    viewerId: user.id,
  };
}
