// Static, edge-cached. The network's one privacy page (Prelum's privacyPolicy) with Foxing's facts.
import { BUSINESS_ADDRESS, BUSINESS_NAME } from "@dustinedwards/site-runtime/business";
import { privacyPolicy } from "@drdustinedwards/site-helpers/privacy";
import { LegalDoc } from "capsomer/react/legal-doc";
import "capsomer/legal-doc.css";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { PRIVACY_EMAIL } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import { THEME_PREF_KEY } from "~/lib/theme";
import type { Route } from "./+types/privacy";

const UPDATED = "2026-12-22";

const policy = privacyPolicy({
  site: "Foxing",
  host: "foxing.app",
  email: PRIVACY_EMAIL,
  updated: UPDATED,
  operator: BUSINESS_NAME,
  address: BUSINESS_ADDRESS,
  // wrangler.jsonc.example: logs on, every request traced.
  traces: 1,
  features: [
    {
      id: "account",
      title: "Your account",
      blocks: [
        "An account holds your email address and name, and the profile details you choose to add: username, display name, bio and avatar.",
        "You sign in with an email link or code, a passkey, or Google or Apple. A passkey leaves only its public key with Foxing; the private key stays on your device. If you sign in with Google or Apple, Foxing receives your name and email address from them and keeps none of their access tokens.",
        [
          "Each sign-in session, for 30 days: your IP address, browser, and the city, region and country Cloudflare places the request in.",
          "A history of sign-ins and account changes, kept for a year.",
        ],
        "Cloudflare Turnstile checks the sign-up form to stop automated requests.",
      ],
    },
    {
      id: "reading",
      title: "What you read and write",
      blocks: [
        "Your shelves and each book's status, your ratings, reading progress, reading sessions and streaks, the goals you set, your highlights and notes, diary entries, reading lists, vocabulary and custom shelves. They are yours: if you mark something private it stays private, and if you post it in a public space it is public.",
        "Your reading position and changes sync between the website and the phone app through Foxing's servers.",
      ],
    },
    {
      id: "clubs",
      title: "Clubs and sharing",
      blocks: [
        "A club holds its members, threads, posts, polls and votes, meetings and who said they would come. Following people and adding close friends, reactions, and the activity feed and notifications built from them are stored with your account. Activity and notifications are deleted after a year.",
        "A club you created passes to the member you choose when you delete your account, so its members keep their discussions; a club with no other members is deleted.",
        "A club's leader sees your email address only if you tick the box that shares it with them. Untick it and they stop seeing it.",
        "When you report a post, note or person, Foxing keeps the report: what you reported, the reason and any note you add. Its staff read it to decide what to do. When you block someone, Foxing keeps that so it can hide what they write from you.",
      ],
    },
    {
      id: "plus",
      title: "Foxing Plus and payments",
      blocks: [
        "Payments for Plus on foxing.app are handled by Stripe. You pay on Stripe's own page, so Foxing never sees or stores your card number. Foxing sends Stripe your email address, and keeps your Stripe customer and subscription identifiers, the plan and the payment events Stripe reports.",
        "If you subscribe in the phone app, Apple or Google takes the payment and Foxing never sees your card. RevenueCat, which connects the two stores to Foxing, receives your Foxing account identifier and the purchase record, and tells Foxing whether your subscription is active.",
      ],
    },
    {
      id: "ai",
      title: "AI features",
      blocks: [
        "Plus has two AI features, both run by Anthropic, through Cloudflare AI Gateway, which logs no request or reply text.",
        [
          "The reading companion sends Anthropic the book's title, author, description and subjects, the passage you selected, the chapter, your message, and the last ten messages of that conversation. Foxing keeps each conversation with your account.",
          "Find your next book sends Anthropic your favorite genres and the titles and authors of the books you recently read or rated highly, with your ratings, and the authors you return to.",
        ],
      ],
    },
    {
      id: "phone",
      title: "The phone app",
      blocks: [
        "When you turn on notifications, Foxing sends each notification's title and text to Expo's push service, with your device's push token, so it reaches your phone. The phone app also sends Sentry error reports from your device; Foxing keeps that Sentry project's console output off, so the text you read and write is not attached.",
      ],
    },
  ],
  storage: [
    {
      name: ["__Secure-better-auth.session_token", "__Secure-better-auth.device"],
      kind: "cookie",
      does: "your sign-in, and the device it was made on; set only when you sign in",
      lasts: "30 days for the session and up to 400 days for the device",
    },
    {
      name: THEME_PREF_KEY,
      kind: "local storage",
      does: "your light or dark choice",
      lasts: "until you clear your browser's data",
    },
  ],
  recipients: [
    {
      name: "Stripe",
      does: "takes your card payment for Plus",
      policy: "https://stripe.com/privacy",
    },
    {
      name: "Apple and Google",
      does: "take your payment if you subscribe in the phone app",
    },
    {
      name: "RevenueCat",
      does: "checks phone app purchases with Apple and Google for Foxing",
      policy: "https://www.revenuecat.com/privacy",
    },
    {
      name: "Anthropic",
      does: "writes the AI features' replies from what the section above lists",
      policy: "https://www.anthropic.com/legal/privacy",
    },
    {
      name: "Expo",
      does: "delivers push notifications to the phone app",
    },
    {
      name: "Google and Apple",
      does: "also sign you in if you choose them, and tell Foxing your name and email address",
    },
  ],
  retention: [
    "Sign-in sessions: 30 days. Sign-in history: a year. Activity and notifications: a year.",
    "Everything else on your account: until you delete it. Deleting your account removes your profile, library, reading history, highlights, notes, goals and conversations.",
  ],
  choices: [
    "From settings you can download a JSON archive of everything tied to your account, and you can delete your account outright. [Delete your account](/delete-account) has the steps, and what to do if you cannot sign in.",
  ],
});

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Privacy",
    description:
      "What Foxing collects, where your data is stored, and the rights you have over it.",
    pathname: location.pathname,
  });
}

export default function Privacy() {
  return (
    <PageShell>
      <Container className="measure-prose">
        <LegalDoc title={policy.title} updated={policy.updated} sections={policy.sections} />
      </Container>
    </PageShell>
  );
}
