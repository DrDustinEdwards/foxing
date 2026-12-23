// Shared by the e2e seed scripts: makes one persistent e2e account ready to sign in and
// use. The user row and its e2e passkey go straight into D1 (Foxing has no passwords, and
// a new reader's first sign-in is an email link no script can click), then the script
// signs in with the passkey and onboards the account so authed pages do not bounce to
// /onboarding. Idempotent: an existing account keeps its row and gets its passkey again.
import { putUser, signInWithPasskey } from "../e2e/passkey.ts";

export async function seedAccount({ base, email, name, username }) {
  putUser(email, name);

  const cookie = await signInWithPasskey(base, email);
  const onboard = await fetch(new URL("/api/v1/me/onboard", base), {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: new URL(base).origin },
    body: JSON.stringify({ username }),
  });
  if (!onboard.ok && onboard.status !== 409) {
    console.warn(`Onboard returned ${onboard.status} for ${email}. Complete it once in the UI.`);
  }
}
