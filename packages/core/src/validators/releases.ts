import { z } from "zod";
import { webUrl } from "./web-url";

export const rightsBasisValues = ["own_work", "licensed", "public_domain"] as const;

const rightsInput = z.object({
  basis: z.enum(rightsBasisValues),
  statement: z.string().trim().min(1).max(2000),
});

export const createReleaseInput = z.object({
  title: z.string().trim().min(1).max(300),
  author: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(4000).optional(),
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/),
  coverUrl: webUrl().optional(),
  aiAllowed: z.boolean(),
  rights: rightsInput,
});
export type CreateReleaseInput = z.infer<typeof createReleaseInput>;

export const updateReleaseInput = createReleaseInput
  .extend({ openToClubs: z.boolean(), notInSelect: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "no fields to update" });
export type UpdateReleaseInput = z.infer<typeof updateReleaseInput>;

const chapterFields = {
  chapterId: z.string().min(1).max(40).optional(),
  title: z.string().trim().min(1).max(200),
  status: z.enum(["draft", "ready"]),
};

/** A typed chapter, from Foxing's form or Carrel. */
export const putReleaseChapterInput = z.object({
  ...chapterFields,
  format: z.enum(["markdown", "html"]),
  content: z.string().min(1),
});

/** A Word file is the raw body; these come in the query. */
export const putReleaseChapterQuery = z.object(chapterFields);
