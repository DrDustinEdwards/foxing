import type { z } from "zod";

/**
 * Ties a schema to its request's type in @foxing/types, both ways: what the schema answers is that type, and everything of that type is
 * let past it. A field or a kind added to one and not the other fails the type-check.
 */
export const wire =
  <T>() =>
  <S extends z.ZodType<T>>(schema: S & ([T] extends [z.input<S>] ? unknown : never)): S =>
    schema;
