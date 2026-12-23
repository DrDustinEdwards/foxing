import { contactSection } from "~/components/contact-section";
import { PageShell } from "~/components/page-shell";
import { LegalDoc, type LegalSection } from "capsomer/react/legal-doc";
import "capsomer/legal-doc.css";
import { Container } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { LEGAL_EMAIL } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/terms";

const UPDATED = "2026-12-22";

const SECTIONS: LegalSection[] = [
  {
    id: "the-short-version",
    title: "The short version",
    body: (
      <p>
        Read the books, save passages, talk about them with other readers. Do not abuse the
        community or other people. Keep your account credentials private. That covers most of it.
      </p>
    ),
  },
  {
    id: "who-can-use-foxing",
    title: "Who can use Foxing",
    body: (
      <p>
        You must be at least 13 years old. If the law where you live sets a higher minimum age for
        consenting to data processing, you must meet that age instead.
      </p>
    ),
  },
  {
    id: "your-account",
    title: "Your account",
    body: (
      <p>
        You are responsible for what happens under your account. One human per account. We can
        suspend accounts that break these terms.
      </p>
    ),
  },
  {
    id: "content-you-post",
    title: "Content you post",
    body: (
      <p>
        You keep ownership of what you write. By posting in a public space you give Foxing a license
        to display it on the platform. If you delete it, we stop showing it.
      </p>
    ),
  },
  {
    id: "what-is-not-allowed",
    title: "What is not allowed",
    body: (
      <>
        <p>Nothing you post, and no name, picture or profile you use, may contain:</p>
        <ul>
          <li>threats, harassment or bullying;</li>
          <li>hatred of people for who they are;</li>
          <li>sexually explicit material, or any sexual material involving a minor;</li>
          <li>encouragement of violence or self-harm;</li>
          <li>another person's private information;</li>
          <li>spam, scams or impersonation;</li>
          <li>anything unlawful, or work you have no right to share.</li>
        </ul>
        <p>
          Posts are checked by a filter before they appear. You can report any post, note or person,
          and block anyone. Foxing removes what breaks these rules and can suspend or close the
          account behind it.
        </p>
      </>
    ),
  },
  {
    id: "catalog-content",
    title: "Catalog content",
    body: (
      <p>
        Books in the catalog are public-domain editions, primarily from Standard Ebooks and Project
        Gutenberg, and you can read them on the web and in the app. Where copyright applies, we
        honor it. Dictionary definitions come from Wiktionary, shortened, and are shared under the
        Creative Commons Attribution-ShareAlike 4.0 license; each one links to its source.
      </p>
    ),
  },
  {
    id: "ai-output",
    title: "AI output",
    body: (
      <p>
        Some text on Foxing, such as book descriptions and notes on authors, may be written with AI
        help. It is provided as-is and can be wrong, so do not treat it as the last word on a book.
      </p>
    ),
  },
  {
    id: "paid-plans",
    title: "Paid plans",
    body: (
      <p>
        Reading is free. Foxing Plus is a paid subscription that renews automatically until
        canceled. You can cancel any time from settings. Refunds are at our discretion within seven
        days of a charge.
      </p>
    ),
  },
  {
    id: "termination",
    title: "Termination",
    body: (
      <p>
        You can delete your account whenever you like. We can terminate accounts that abuse the
        service or violate the law.
      </p>
    ),
  },
  {
    id: "no-warranty",
    title: "No warranty",
    body: <p>The service is provided as-is. We aim for uptime but cannot guarantee it.</p>,
  },
  { id: "governing-law", title: "Governing law", body: <p>Texas, USA.</p> },
  contactSection(LEGAL_EMAIL),
];

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Terms of service",
    description: "The agreement for using Foxing: your account, your content, and the catalog.",
    pathname: location.pathname,
  });
}

export default function Terms() {
  return (
    <PageShell>
      <Container className="measure-prose">
        <LegalDoc title="Terms of service" updated={UPDATED} sections={SECTIONS} />
      </Container>
    </PageShell>
  );
}
