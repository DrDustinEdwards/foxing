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
    id: "books-you-bring",
    title: "Books you bring",
    body: (
      <>
        <p>
          <strong>Your book stays yours.</strong> You keep the copyright and every other right in
          what you write. Foxing does not become its owner or its exclusive publisher, and you may
          publish it anywhere else at any time.
        </p>
        <p>
          <strong>What you allow Foxing to do.</strong> You give Foxing a non-exclusive permission
          to store your text, show each chapter to the readers you open it to, and build the ebook
          file from your chapters. Selling the finished book through Foxing is covered by terms you
          accept when you turn selling on. The permission ends when you remove or withdraw the book,
          except as set out below.
        </p>
        <p>
          <strong>What you promise.</strong> You wrote the book, or you hold a license that lets you
          share it this way, or it is in the public domain in the United States. It does not
          infringe anyone's rights, and no exclusive deal, such as Amazon's KDP Select, keeps it off
          Foxing. If you rely on a license, you show it to Foxing when asked.
        </p>
        <p>
          <strong>Withdrawing.</strong> You can remove a book at any time. If readers have already
          been given chapters in a read, it is withdrawn instead of deleted: it takes no new
          readers, and readers who hold a seat keep the chapters opened to them until their read
          ends. After that Foxing deletes the files. Readers keep their own notes.
        </p>
        <p>
          <strong>When Foxing withdraws a book.</strong> Foxing may close a book to all readers
          after a credible complaint that it infringes someone's rights, or if it breaks these
          terms. Foxing tells you, and tells you how to answer.
        </p>
        <p>
          <strong>The AI helper.</strong> It reads your book only if you tick the box that allows
          it. It explains passages and recaps chapters for readers. It does not write or change your
          text, and your text is not used to train AI models.
        </p>
        <p>
          <strong>If Foxing closes.</strong> Foxing gives notice and time to download your text, and
          its permission to use your book ends. Readers can download the books they bought and keep
          them.
        </p>
      </>
    ),
  },
  {
    id: "supporting-a-writer",
    title: "Supporting a writer",
    body: (
      <>
        <p>
          You must be 18 or over to pay a writer. A membership renews each month at the price on the
          writer's page until you stop it, and it then lasts to the end of the month you paid for.
          You can have a month's payment back if no chapter has opened since you paid it. A one-time
          support payment buys nothing and is returned only if the writer returns it.
        </p>
        <p>
          The writer receives what members and supporters pay, less the card fee and Foxing's 10% of
          what is left. If you share your email with a writer, the writer has it and may write to
          you outside Foxing. You can stop sharing it, but Foxing cannot take back a copy already
          downloaded.
        </p>
      </>
    ),
  },
  {
    id: "copyright-complaints",
    title: "Copyright complaints",
    body: (
      <p>
        If you believe a book on Foxing infringes your copyright, write to the address at the end of
        this page with: the work you own, where it appears on Foxing, your contact details, a
        statement that you believe in good faith that the use is not authorized, a statement under
        penalty of perjury that your notice is accurate and that you own the work or act for its
        owner, and your signature. Foxing withdraws the book while it looks at the complaint and
        tells the person who brought it, who may answer with a counter-notice. Accounts that
        infringe repeatedly are closed.
      </p>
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
