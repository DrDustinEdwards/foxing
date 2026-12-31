import { adminEmails } from "@dustinedwards/site-runtime/access";
import { Hono } from "hono";
import { accountReads, checkSuccessors, deleteAccountInput, exportAccount } from "@foxing/core";
import { errors } from "../error";
import { parseOptionalJson, requireFresh, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { readBilling } from "./reads";

export const accountRoutes = new Hono<Env>();

accountRoutes.get("/account/export", rateLimit("read"), async (c) => {
  const session = requireSession(c);
  await requireFresh(c, "download your data");
  const data = await exportAccount(c.get("db"), session.id);
  const body = JSON.stringify(
    { exportedAt: new Date().toISOString(), user: session, data },
    null,
    2,
  );
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="foxing-export-${session.id}.json"`,
    },
  });
});

// What deleting the account does to each read the person leads.
accountRoutes.get("/account/clubs", async (c) => {
  const session = requireSession(c);
  const reads = await accountReads(c.get("db"), session.id, readBilling(c));
  return c.json({
    clubs: reads.map(({ read, candidates, suggested, outcome, refundCents }) => ({
      clubId: read.id,
      name: read.title,
      candidates,
      suggested,
      outcome,
      refundCents,
    })),
  });
});

// DELETE /account erases through Better Auth's deleteUser (the Worker's deps.deleteUser) so sessions, passkeys and Google and Apple links go too;
// the optional { successors } body falls back to defaults.
accountRoutes.delete("/account", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseOptionalJson(c, deleteAccountInput);
  // A bad pick is refused before anything is deleted.
  await checkSuccessors(
    c.get("db"),
    session.id,
    input.successors,
    readBilling(c),
    adminEmails(c.env),
  );
  await requireFresh(c, "delete your account");
  const done = await c.get("deleteUser")(c.req.raw, c.env, {
    userId: session.id,
    successors: input.successors,
    billing: readBilling(c),
  });
  if (done === "not_fresh") throw errors.notFresh("delete your account");
  return c.body(null, 204);
});
