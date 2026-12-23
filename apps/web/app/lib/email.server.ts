// Transactional email via the Cloudflare Email Service send_email binding (EMAIL), rendered by Capsomer's email templates (which escape every value and refuse a non-https link).

import { EmailNotSent, isRecipientSuppressed, sendEmail } from "@dustinedwards/site-runtime/email";
import { type NoticeDetail, SIGN_IN_EXPIRES_IN_WORDS } from "@dustinedwards/site-runtime/sign-in";
import {
  type Brand,
  emailChange,
  magicLink,
  type Rendered,
  renderEmail,
  securityNotice,
  type Template,
} from "capsomer/email";

import { plural } from "@drdustinedwards/site-helpers/text";
import { BUSINESS_ADDRESS, BUSINESS_NAME } from "@dustinedwards/site-runtime/business";
import { NOTIFICATION_LABELS, notificationPath } from "@foxing/client";
import { createDb, meetingCalendar, push } from "@foxing/core";

/** The brand of every mail, which ends with the mailing address. */
const common = {
  brand: { name: "Foxing", family: "fox" } as Brand,
  footer: [`${BUSINESS_NAME}, ${BUSINESS_ADDRESS}`],
};

/** Sends one mail; a link or code in `secrets` and the recipient are cut out of a logged error, never the body. */
async function send(
  env: Env,
  to: string,
  mail: Rendered & { headers?: Record<string, string>; attachments?: EmailAttachment[] | null },
  secrets: string[] = [],
): Promise<void> {
  // A .invalid address never resolves (RFC 2606): the throwaway e2e accounts use them, and mail to one only bounces, which counts
  // against foxing.app's sending reputation.
  if (/@[^@]*\.invalid$/i.test(to)) return;
  const outcome = await sendEmail(
    env.EMAIL,
    { to, from: { email: env.EMAIL_FROM, name: "Foxing" }, ...mail },
    { secrets },
  );
  if (!outcome.sent) throw new EmailNotSent(outcome.code);
}

export function sendMagicLinkEmail(
  env: Env,
  to: string,
  { url, token, code }: { url: string; token: string; code: string },
): Promise<void> {
  const mail = renderEmail(magicLink, {
    ...common,
    to,
    url,
    code,
    expiresIn: SIGN_IN_EXPIRES_IN_WORDS,
    copy: { subject: "Your Foxing sign-in link" },
  });
  return send(env, to, mail, [url, token, code]);
}

const signInCode: Template<{ code: string }> = {
  name: "sign-in-code",
  subject: (d) => `${d.code} is your Foxing sign-in code`,
  blocks: (d) => [
    { type: "heading", text: "Your Foxing sign-in code" },
    { type: "code", text: d.code },
    {
      type: "fine",
      text: `It works once, for ${SIGN_IN_EXPIRES_IN_WORDS}. If you did not request it, ignore this message.`,
    },
  ],
};

export function sendSignInCodeEmail(env: Env, to: string, code: string): Promise<void> {
  return send(env, to, renderEmail(signInCode, { ...common, to, code }), [code]);
}

// The email change sends two mails: the current address approves, then the new one confirms, each via /email/confirm.
// Better Auth's links are stateless JWTs good for this long (auth.server.ts), which the mail says.
export const EMAIL_CHANGE_HOURS = 1;
const EMAIL_CHANGE_EXPIRES_IN = plural(EMAIL_CHANGE_HOURS, "hour");

export function sendChangeEmailConfirmation(
  env: Env,
  to: string,
  newEmail: string,
  url: string,
): Promise<void> {
  const mail = renderEmail(emailChange, {
    ...common,
    to,
    step: "current",
    newEmail,
    url,
    expiresIn: EMAIL_CHANGE_EXPIRES_IN,
  });
  return send(env, to, mail, [url]);
}

export function sendVerificationEmail(env: Env, to: string, url: string): Promise<void> {
  const mail = renderEmail(emailChange, {
    ...common,
    to,
    step: "new",
    url,
    expiresIn: EMAIL_CHANGE_EXPIRES_IN,
  });
  return send(env, to, mail, [url]);
}

export function sendSecurityNoticeEmail(env: Env, to: string, detail: NoticeDetail): Promise<void> {
  const url = new URL("/settings", env.BETTER_AUTH_URL).href;
  return send(env, to, renderEmail(securityNotice, { ...common, to, ...detail, url }));
}

const notification: Template<{ title: string; body: string | null; url: string }> = {
  name: "notification",
  subject: (d) => d.title,
  blocks: (d) => [
    { type: "heading", text: d.title },
    ...(d.body ? [{ type: "paragraph" as const, text: d.body.split("\n") }] : []),
    { type: "button", label: "Open Foxing", url: d.url },
  ],
};

/**
 * The email copy of one notification, with its category's unsubscribe link in the footer and in the headers a mail app's own
 * unsubscribe button uses (RFC 8058; developers.cloudflare.com/email-service/reference/headers). Refuses to send without the
 * signing secret, since a notification email with no way out must not go.
 */
export async function sendNotificationEmail(env: Env, mail: push.NotificationEmail): Promise<void> {
  if (!env.EMAIL_LINK_SECRET) throw new EmailNotSent("not_configured");
  const token = await push.unsubscribeToken(env.EMAIL_LINK_SECRET, mail.userId, mail.category);
  const at = (path: string) => new URL(path, env.BETTER_AUTH_URL).href;
  const label = NOTIFICATION_LABELS[mail.category].toLowerCase();
  const rendered = renderEmail(notification, {
    ...common,
    footer: [
      { text: `Stop emails about ${label}`, url: at(`/email/unsubscribe?token=${token}`) },
      { text: "All notification settings", url: at("/settings") },
      ...common.footer,
    ],
    to: mail.to,
    title: mail.title,
    body: mail.body,
    url: at(notificationPath(mail.data) ?? "/today"),
  });
  const headers = {
    "List-Unsubscribe": `<${at(`/api/v1/email/unsubscribe?token=${token}`)}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
  return send(env, mail.to, { ...rendered, headers, attachments: await calendarFor(env, mail) }, [
    token,
  ]);
}

/** A meeting's email carries the meeting as a calendar file, so one tap puts it in the reader's calendar. */
async function calendarFor(
  env: Env,
  mail: push.NotificationEmail,
): Promise<EmailAttachment[] | undefined> {
  const meetingId = mail.type === "meeting_reminder" && mail.data?.meetingId;
  if (typeof meetingId !== "string") return undefined;
  const file = await meetingCalendar.meetingCalendarFile(
    createDb(env.DB),
    meetingId,
    env.BETTER_AUTH_URL,
    Date.now(),
  );
  // A meeting called off since the reminder was written sends no file to add.
  if (!file || file.isCancelled) return undefined;
  const bytes = new TextEncoder().encode(file.body);
  return [
    { content: bytes, filename: file.filename, type: "text/calendar", disposition: "attachment" },
  ];
}

type EmailAttachment = {
  content: Uint8Array;
  filename: string;
  type: string;
  disposition: "attachment";
};

/** A suppressed address bounced or complained: it is never mailed again, so the copy is given up, not retried. */
export const emailUndeliverable = isRecipientSuppressed;
