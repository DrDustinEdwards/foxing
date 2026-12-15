import { describe, expect, it } from "vitest";
import { sendMagicLinkEmail } from "../app/lib/email.server";

// The e2e accounts use .invalid addresses; mail to one only bounces and costs foxing.app its sending reputation.
describe("transactional mail", () => {
  const sent: unknown[] = [];
  const env = {
    EMAIL: { send: async (m: unknown) => (sent.push(m), { messageId: "m" }) },
    EMAIL_FROM: "no-reply@foxing.app",
  } as unknown as Env;
  const link = { url: "https://foxing.app/x", token: "t", code: "123456" };

  it("sends nothing to a .invalid address", async () => {
    await sendMagicLinkEmail(env, "e2e-1@foxing.invalid", link);
    expect(sent).toEqual([]);
  });

  it("still sends to a real address", async () => {
    await sendMagicLinkEmail(env, "ada@example.com", link);
    expect(sent).toHaveLength(1);
  });
});
