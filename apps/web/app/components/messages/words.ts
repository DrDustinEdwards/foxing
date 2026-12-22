import type { MessageBar } from "@foxing/types";

/** Why the reader cannot write here, said to them. The other reader's side is one sentence whatever the cause. */
export const BAR_WORDS: Record<MessageBar, string> = {
  off: "Your messages are off. Turn them on to write.",
  adult: "Messages are for readers who are 18 or older.",
  them: "This reader does not take messages.",
  apart: "You can message only a reader who shares a club or a read with you.",
  waiting: "Your request has not been answered yet. You can write again once it is.",
};
