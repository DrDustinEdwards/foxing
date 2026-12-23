// The share card of a reader's year. Only a public profile has one: anyone else's is a 404.
import { plural } from "@drdustinedwards/site-helpers/text";
import { cardText } from "@dustinedwards/site-runtime/share-card";
import { views } from "@foxing/core";
import { loaderBase, yearParam } from "~/lib/loader.server";
import { cardFrame, ogCard } from "~/lib/og.server";
import { SITE_ORIGIN } from "~/lib/origins";
import type { Route } from "./+types/og-recap";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const year = yearParam(params.year);
  // One stored card serves everyone, so it is always the signed-out visitor's.
  const data = year && (await views.recap(db, { username: params.username }, year, null));
  if (!data) throw new Response("Not found", { status: 404 });

  const line = `${data.displayName} read ${plural(data.recap.booksFinished, "book")}`;
  const top = data.recap.topBooks.slice(0, 3).map((b) => b.title);
  const card = await ogCard(
    `recap/${params.username}/${year}`,
    { line, top: top.join("|") },
    ({ titleFamily }) =>
      cardFrame(
        `<div style="display:flex;font-family:'${titleFamily}';font-size:64px;font-weight:600;color:#16100B;line-height:1.05;">${cardText(line)}</div>` +
          `<div style="display:flex;flex-direction:column;margin-top:28px;">${top
            .map(
              (t) =>
                `<div style="display:flex;font-size:30px;color:#3E3028;margin-top:10px;"><div style="display:flex;width:30px;height:3px;background:#D4622E;margin-right:16px;align-self:center;"></div>${cardText(t)}</div>`,
            )
            .join("")}</div>`,
        { label: `FOXING - YEAR IN READING ${year}` },
      ),
  );
  return card.status === 503 ? Response.redirect(SITE_ORIGIN, 302) : card;
}
