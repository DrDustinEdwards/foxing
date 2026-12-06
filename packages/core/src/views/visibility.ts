/** A stored profile visibility pref (`profile`, `progress`) is public unless it says otherwise: one reading for every view.
 *  An unset pref is public; "private" and any value that is not "public" are not. */
export function isPublicPref(value: string | undefined | null): boolean {
  return (value ?? "public") === "public";
}
