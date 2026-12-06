/** The URL when it is an http(s) link, else null: an `openURL` or a saved link never takes another scheme (tel:, intent:, file:). */
export function webUrlOrNull(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const { protocol } = new URL(value.trim());
    return protocol === "https:" || protocol === "http:" ? value.trim() : null;
  } catch {
    return null;
  }
}
