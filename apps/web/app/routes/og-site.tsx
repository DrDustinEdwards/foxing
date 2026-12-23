import { cardFrame, ogCard } from "~/lib/og.server";

export function loader() {
  return ogCard("site", {}, ({ titleFamily }) =>
    cardFrame(
      `<div style="display:flex;flex-direction:column;font-family:'${titleFamily}';font-size:92px;font-weight:600;color:#16100B;line-height:1.02;"><div style="display:flex;">Read the classics,</div><div style="display:flex;">free.</div></div>` +
        `<div style="display:flex;margin-top:30px;font-size:34px;color:#3E3028;">Public-domain books, a reader, and your shelves.</div>`,
    ),
  );
}
