import { useState } from "react";

/** Signing out from the site's header and the admin's. The auth client loads only when it is asked for. */
export function useSignOut() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signOut = () => {
    setPending(true);
    setError(null);
    void import("~/lib/auth-client")
      .then((m) => m.signOutToHome())
      .catch(() => setError("You are still signed in: signing out did not work. Try again."))
      .finally(() => setPending(false));
  };
  return { signOut, pending, error };
}
