// The username rule is the one the server enforces (`USERNAME_RE`), on what was typed trimmed and lowercased, so a name is never refused
// by the server after the form accepted it, or refused by the form after the server would take it.
import { USERNAME_RE } from "@foxing/types";

export const USERNAME_HINT = "Use 3 to 30 lowercase letters, numbers, or underscores.";

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUsername(raw: string): boolean {
  return USERNAME_RE.test(normalizeUsername(raw));
}
