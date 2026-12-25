// The one-time yes before the first thing a reader shares: an AI model reads it before other readers do (core domain/screen.ts). The
// server refuses with `share_consent` until then; the API client asks and sends the write again (http.ts).

/** The one-time yes to AI help (the Ask panel's AI_CONSENT gives the same yes), as the picks page words it: what choosing books sends. */
export const AI_PICKS_CONSENT =
  "AI help is run by Anthropic. To choose books for you, your favorite genres, the books you have finished, and your ratings are sent to Anthropic.";

/** What the reader agrees to, the same on the website and the phone. */
export const SHARE_CONSENT = {
  title: "Before you share",
  body: "Before other readers see what you share, an automated check reads it. The check uses an AI model from Anthropic. If it is unsure, a person looks first.",
  agree: "Agree and share",
  /** `privately`: what they wrote can be saved for themselves alone; a club's post cannot. */
  refuse: (privately: boolean) => (privately ? "Keep it private" : "Not now"),
};
