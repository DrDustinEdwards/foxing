// The share card of a reader's year. Only a public profile has one: anyone else's is a 404.
import { plural } from "@drdustinedwards/site-helpers/text";
import { cardText } from "@dustinedwards/site-runtime/share-card";
import { views } from "@foxing/core";
import { loaderBase, yearParam } from "~/lib/loader.server";
import { CARD_MUTED, cardFrame, headline, ogCard } from "~/lib/og.server";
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
  const card = await ogCard(`recap/${params.username}/${year}`, { line, top: top.join("|") }, () =>
    cardFrame(
      headline(cardText(line), 90) +
        `<div style="display:flex;flex-direction:column;margin-top:28px;">${top
          .map(
            (t) =>
              `<div style="display:flex;font-size:30px;color:${CARD_MUTED};margin-top:10px;">${cardText(t)}</div>`,
          )
          .join("")}</div>`,
      { label: `Year in reading, ${year}` },
    ),
  );
  return card.status === 503 ? Response.redirect(SITE_ORIGIN, 302) : card;
}
