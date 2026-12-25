// The phone's screens for what is not open yet, by the web page each one is (NOT_OPEN, packages/client/src/not-open.ts): the root
// layout keeps them shut, and a list of links leaves them out. A screen opens when its page does.
import { isOpen } from "@foxing/client/not-open";

/** The screens (files under app/) that are a page the web can close. Saved words is not here: the phone fills that list. */
export const SCREEN_PAGES: Record<string, string> = {
  "writers/index": "writers",
  "writers/[username]": "writers/:username",
  "writer-page": "write/page",
  payouts: "payouts",
  botm: "book-of-the-month",
  "rooms/[meetingId]": "reads/:slug/meetings/:meetingId/room",
};

export const CLOSED_SCREENS = Object.keys(SCREEN_PAGES).filter(
  (screen) => !isOpen(SCREEN_PAGES[screen]!),
);

/** Whether the screen a link opens is open: "/writers" is the screen writers/index. */
export const screenOpen = (href: string) =>
  !CLOSED_SCREENS.some((screen) => `/${screen}`.replace(/\/index$/, "") === href);
