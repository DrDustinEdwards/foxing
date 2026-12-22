// The Locator schema is deliberately permissive: it keeps the full Readium Locator (text.before/after and extras like cssSelector/fragments)
// verbatim so re-anchoring survives duplicate phrases; mobile ignores fields it does not use.
import { z } from "zod";

export const locatorText = z
  .object({
    before: z.string().optional(),
    highlight: z.string().optional(),
    after: z.string().optional(),
  })
  .passthrough();

export const locatorLocations = z
  .object({
    fragments: z.array(z.string()).optional(),
    progression: z.number().min(0).max(1).optional(),
    totalProgression: z.number().min(0).max(1).optional(),
    position: z.number().optional(),
  })
  .passthrough();

export const locator = z
  .object({
    href: z.string(),
    type: z.string(),
    title: z.string().optional(),
    locations: locatorLocations.optional(),
    text: locatorText.optional(),
  })
  .passthrough();
export type Locator = z.infer<typeof locator>;

export const saveProgressInput = z.object({
  bookId: z.string().min(1),
  locator: locator,
  progressPct: z.number().min(0).max(100),
});
export type SaveProgressInput = z.infer<typeof saveProgressInput>;
