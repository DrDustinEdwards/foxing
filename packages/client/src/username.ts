// The username rule, the one the server enforces (core `username` validator): trimmed and lowercased, 3 to 30 of
// letters, digits and underscores. Web and mobile check against this one, so a name is never refused by the server
// after the form accepted it, or refused by the form after the server would take it.
export const USERNAME_RE = /^[a-z0-9_]{3,30}$/;

export const USERNAME_HINT = "Use 3 to 30 lowercase letters, numbers or underscores.";

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUsername(raw: string): boolean {
  return USERNAME_RE.test(normalizeUsername(raw));
}
