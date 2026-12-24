# e2e rules

Permanent rule for every spec in this directory:

**Interact only with what a human can see and click.**

- Drive the visible control: `getByRole`, `getByText`, `click`, `fill`, and
  `selectOption` on the actual on-screen element.
- Never dispatch synthetic DOM events, never set values on hidden inputs, never
  reach past the rendered UI to force a state the user cannot reach by clicking.
- Stubbing the network response (`page.route`) is allowed to make assertions
  deterministic; the interaction that triggers the request must still be a real
  click/select on the visible control.

Why: a prior "verification" of the library write flow passed by calling the API
directly with a header-injected session (`x-test-user`) and never touched the
rendered control. It reported success while a human could not commit a selection.
A test that does not click what the user clicks proves nothing about the user.

The integration tests in `test/` name their caller in an `x-test-user` header. They prove what
the API answers; only these specs prove what a reader can do.

## Signed-in specs

The `*.setup.ts` files sign each account in by clicking "Sign in with a passkey" on the login page and save the browser's own
session under `e2e/.auth/`. The passkey sits in Chromium's virtual authenticator, the way a reader's sits in their phone or
password manager. No cookie injection, no minted tokens, no header sessions. The accounts are lasting ones, seeded once in
the target D1; `scripts/seed-e2e-passkeys.mjs` makes the key they share, `E2E_PASSKEY_PRIVATE_KEY`.

## Projects

| Project         | Runs                                                                                                                                   | Needs                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `public`        | the specs in `e2e/`, signed out                                                                                                        | nothing                                                                         |
| `authed`        | `e2e/authed/`, as the free account (`setup`)                                                                                           | the key, `E2E_EMAIL` (`seed-e2e-user.mjs`)                                      |
| `authed-plus`   | `e2e/authed-plus/`, as the Plus account (`setup-plus`), with the free one as a second reader                                           | also `E2E_PLUS_EMAIL` (`seed-e2e-plus-user.mjs`)                                |
| `authed-social` | `e2e/authed-social/`, as the Plus account and readers B and C (`setup-social`)                                                         | the key, `E2E_PLUS_EMAIL`, `E2E_B_EMAIL`, `E2E_C_EMAIL` (`seed-e2e-social.mjs`) |
| `onboarding`    | `onboarding-flow.spec.ts`, which writes an account of its own into the local D1 with wrangler and deletes it; on the pull request only | the key                                                                         |

`npm run e2e` aims at `http://localhost:5173` unless `PLAYWRIGHT_BASE_URL` names another server, and wrangler writes to the
local D1 unless `E2E_D1_REMOTE=true`. `E2E_BOOK_SLUG` names the book the specs read, `E2E_PLUS_OPEN=false` says Plus cannot be
bought there. A missing address or key fails: a skipped signed-in suite once let a broken flow ship.

A spec takes away what it made, whether it passed or not, and waits for the server's answer to a removal: pages drop a row before
the request is answered, so ending on the empty page can leave it in the live database. What no page can remove (a finished
read, an unpaid checkout's order) is removed after the live run by the `e2e-sweep` job in `ci-cf.yml`, the only one of the
two that holds a Cloudflare key.

Tag a test `@live` when it needs what only the live site has (a book's files, the dictionary, the edge): the pull
request's Browser check skips it, and the run after the deploy does not. The `onboarding` project is the other way round: only the
Browser check runs it, so the run after the deploy needs no key that writes D1.
