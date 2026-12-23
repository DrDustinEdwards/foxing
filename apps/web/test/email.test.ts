import { beforeEach, describe, expect, it } from "vitest";
import { push } from "@foxing/core";
import { sendMagicLinkEmail, sendNotificationEmail } from "../app/lib/email.server";

// The throwaway e2e accounts use .invalid addresses; mail to one only bounces and costs foxing.app its sending reputation.
describe("transactional mail", () => {
  const sent: unknown[] = [];
  beforeEach(() => void sent.splice(0));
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

  const notification: push.NotificationEmail = {
    to: "ada@example.com",
    userId: "u1",
    type: "chapter_open",
    category: "reads",
    title: "Today in Emma in January: Chapter 3",
    body: "Emma: Chapter 3\nDracula: Chapter 7",
    data: { readId: "r1", chapterId: "c3" },
  };
  type Sent = { subject: string; html: string; text: string; headers: Record<string, string> };

  it("a notification email carries its category's unsubscribe link and the one-click headers", async () => {
    const withKey = {
      ...env,
      EMAIL_LINK_SECRET: "sample-secret",
      BETTER_AUTH_URL: "https://foxing.app",
    } as unknown as Env;
    await sendNotificationEmail(withKey, notification);
    const mail = sent[0] as Sent;
    expect(mail.subject).toBe("Today in Emma in January: Chapter 3");
    expect(mail.text).toContain("https://foxing.app/reads/r1/chapters/c3");
    expect(mail.text).toContain("Dracula: Chapter 7");

    // RFC 8058: an https address in angle brackets, and the exact one-click value.
    const header = mail.headers["List-Unsubscribe"];
    const token = /^<https:\/\/foxing\.app\/api\/v1\/email\/unsubscribe\?token=([\w.-]+)>$/.exec(
      header,
    )?.[1];
    expect(mail.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(await push.readUnsubscribeToken("sample-secret", token ?? "")).toEqual({
      userId: "u1",
      category: "reads",
    });
    // The link a person presses opens the page, whose button does the work.
    expect(mail.text).toContain(`https://foxing.app/email/unsubscribe?token=${token}`);
    expect(mail.html).toContain("Stop emails about your reads");
  });

  it("refuses to send a notification email when it cannot sign the unsubscribe link", async () => {
    await expect(sendNotificationEmail(env, notification)).rejects.toThrow("not_configured");
    expect(sent).toEqual([]);
  });
});
