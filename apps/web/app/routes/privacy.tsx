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
import { VIA_COOKIE } from "~/lib/signup-source";
import type { Route } from "./+types/privacy";

const UPDATED = "2026-12-31";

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
        "An account holds your email address and name, and the profile details you choose to add: username, display name, bio, and avatar.",
        "You sign in with an email link or code, a passkey, or Google or Apple. A passkey leaves only its public key with Foxing; the private key stays on your device. If you sign in with Google or Apple, Foxing receives your name and email address from them and keeps none of their access tokens.",
        [
          "Each sign-in session, for 30 days: your IP address, browser, and the city, region, and country Cloudflare places the request in.",
          "A history of sign-ins and account changes, kept for a year.",
        ],
        "If you confirm that you are 18 or older, Foxing keeps the date you did.",
        "Cloudflare Turnstile checks the sign-up form to stop automated requests.",
      ],
    },
    {
      id: "reading",
      title: "What you read and write",
      blocks: [
        "Your shelves and each book's status, your ratings, reading progress, reading sessions and streaks, the goals you set, your highlights and notes, diary entries, reading lists, vocabulary, and custom shelves. They are yours: if you mark something private it stays private, and if you post it in a public space it is public.",
        "Your reading position and changes sync between the website and the phone app through Foxing's servers.",
      ],
    },
    {
      id: "clubs",
      title: "Clubs and sharing",
      blocks: [
        "A club holds its members, threads, posts, polls and votes, meetings, and who said they would come. Following people and adding close friends, reactions, and the activity feed and notifications built from them are stored with your account. Activity and notifications are deleted after a year.",
        "A club you created passes to the member you choose when you delete your account, so its members keep their discussions; a club with no other members is deleted.",
        "A read's leader sees your email address only if you tick the box that shares it with them. Untick it and they stop seeing it.",
        "When you report a post, note, or person, Foxing keeps the report: what you reported, the reason, and any note you add. Foxing reads it to decide what to do. Unless it is about a child's safety, the leaders of the club or read can see what was reported too, but not who reported it. When you block someone, Foxing keeps that so it can hide what they write from you.",
        "One-to-one messages are for adults who turn them on. Foxing stores them so both readers can see them. A person at Foxing reads a message only if the check described under AI features holds it or the reader who got it reports it. A report also shows up to five messages before it. Deleting either account deletes the conversation for both.",
        "A post can carry one picture. Foxing removes the location and camera details stored in it, and shows it only to people who may read the post.",
      ],
    },
    {
      id: "plus",
      title: "Foxing Plus and payments",
      blocks: [
        "Payments for Plus are handled by Stripe. You pay on Stripe's own page, so Foxing never sees or stores your card number. Foxing sends Stripe your email address, and keeps your Stripe customer and subscription identifiers, the plan, and the payment events Stripe reports.",
      ],
    },
    {
      id: "ai",
      title: "AI features",
      blocks: [
        "Before other readers see a post, shared note, review, or message you write, an AI model from Anthropic reads the words and answers one question: should a person look at this first? Foxing does not send your name with them. If the model is unsure, only you can see the piece until a person decides. That person is someone at Foxing or, in a club or read, one of its leaders. The model deletes nothing and closes no account. If it cannot be reached, a word filter decides alone.",
        "The features below are also run by Anthropic. All of these requests go through Cloudflare AI Gateway, which logs no request or reply text.",
        [
          "With Plus, the reading companion sends Anthropic the book's title and author, the passage you selected, your message, the last ten messages of that conversation, summaries of the chapters you have finished, the text of the chapter you are reading up to your place, and the notes the leader of your read shared for those chapters. Nothing else other readers write is sent. Foxing keeps each conversation with your account.",
          "The chapter summaries are made by Anthropic from the book's text, once per chapter, and only for a book that allows AI: classics do, and an upload or a writer's release does only if its owner switches it on.",
          "If you lead a read, you can ask for draft discussion questions. That sends Anthropic the chapters they cover, summaries of the chapters before, and your chapter introductions.",
          "With Plus, Find your next book sends Anthropic your favorite genres and the titles and authors of the books you recently read or rated highly, with your ratings, and the authors you return to.",
        ],
      ],
    },
    {
      id: "connected",
      title: "Apps you connect",
      blocks: [
        "You can connect an AI app, such as Claude, ChatGPT, or Grok, to your account. It can then see your shelves, your place in each book, your ratings and reviews, your notes, your goals, and your reading record. It can also add to them, move a book to another shelf, and move your place, unless you allow it only to look when you connect it. Notes and ratings it adds are private to you, and your shelves follow your own privacy settings, as when you change them yourself. It cannot delete anything, or see your email address, messages, payments, or the text of a book you uploaded.",
        "An app you connect by signing in to Foxing can also see the names of your clubs and reads, the book and the chapter that is due, and when the next meeting is. It never sees the other members or what they write. An app you connect with a key you copy cannot see your clubs.",
        "What the app does with what it sees is up to the company that runs it, under its own privacy policy. Foxing sends it nothing until you connect it. Turn it off in Settings at any time and it stops at once. A connection nobody has used for 180 days ends by itself.",
      ],
    },
    {
      id: "phone",
      title: "The phone app",
      blocks: [
        "When you turn on notifications, Foxing sends each notification's title and text to Expo's push service, with your device's push token, so it reaches your phone. The phone app also sends Sentry error reports from your device; Foxing keeps that Sentry project's console output off, so the text you read and write is not attached.",
      ],
    },
    {
      id: "chrome",
      title: "The browser extension",
      blocks: [
        "Your ebooks, highlights, and notes stay on your computer. The extension never tracks the sites you visit or sees your password. We only receive what you save (book details, quotes with the page title, and Kindle highlights with your notes) and any word you look up. Book tags on Amazon, Goodreads, and Bookshop are optional and checked on your computer.",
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
      name: VIA_COOKIE,
      kind: "cookie",
      does: "which listing brought you here, saved with your account if you sign up; set only when a link from one of our listings says so",
      lasts: "30 days",
    },
    {
      name: THEME_PREF_KEY,
      kind: "local storage",
      does: "your light or dark choice",
      lasts: "until you clear your browser's data",
    },
    ...[
      [
        "foxing:recent-searches",
        "your last few searches",
        "until you sign out or clear your browser's data",
      ],
      ["foxing.reader.settings", "your text size, colors, and page layout in the reader"],
      ["foxing.reader.layers", "which notes you choose to see in the reader"],
      [
        "foxing.reader.place. and the book's id",
        "your place in a book you read without an account",
      ],
      ["foxing:welcome: and the read's id", "that you closed a read's welcome card"],
    ].map(([name, does, lasts = "until you clear your browser's data"]) => ({
      name,
      kind: "local storage" as const,
      does,
      lasts,
    })),
  ],
  recipients: [
    {
      name: "Stripe",
      does: "takes your card payment for Plus",
      policy: "https://stripe.com/privacy",
    },
    {
      name: "Anthropic",
      does: "checks shared writing and messages before others see them, and runs the AI features, using what the section above lists",
      policy: "https://www.anthropic.com/legal/privacy",
    },
    {
      name: "Open Library",
      does: "is a free book catalog run by the Internet Archive. When you search or import your books, we look there for books we do not have. It sees only the words you typed or the ISBN, and nothing about who you are",
      policy: "https://archive.org/about/terms",
    },
    {
      name: "Expo",
      does: "delivers push notifications to the phone app",
    },
    {
      name: "Google and Apple",
      does: "sign you in if you choose them, and tell Foxing your name and email address",
    },
  ],
  retention: [
    "Sign-in sessions: 30 days. Sign-in history: a year. Activity and notifications: a year.",
    "Everything else on your account: until you delete it. Deleting your account removes your profile, library, reading history, highlights, notes, posts, goals, and conversations.",
    "Books and pictures you upload are deleted with your account. Backup copies of them are kept for up to four months after that.",
    "Reports: erased one year after they are answered. If you delete your account, answered reports about you are erased with it. One still waiting is kept until it is answered, and for up to a year after that. While police, a court, or an audit needs a report, Foxing keeps it longer, with the account details of the people in it.",
    "If a child safety report involves your account, Foxing keeps a copy of it, with your account details, after you delete the account: until a person settles it or, if it was sent to the national child safety center, for one year from that day, as the law requires.",
    "Foxing's own record of a payment stays after you delete your account. Your account is removed from it, and Stripe's reference number stays. If you paid for a read, so does the number of its chapters you had finished, which decides what a refund returns.",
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
