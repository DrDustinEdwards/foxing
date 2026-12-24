import { CARD_MUTED, cardFrame, headline, ogCard } from "~/lib/og.server";

export function loader() {
  return ogCard("site", {}, () =>
    cardFrame(
      headline("Just finish the foxing book.", 130) +
        `<div style="display:flex;margin-top:30px;font-size:34px;color:${CARD_MUTED};">Public-domain books, a reader, and your shelves.</div>`,
    ),
  );
}
