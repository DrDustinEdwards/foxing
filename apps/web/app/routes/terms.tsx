import {
  BOOK_SHARE_PERCENT,
  DISPUTE_FEE_CENTS,
  LEADER_SHARE_PERCENT,
  MIN_PAYOUT_CENTS,
  FINISH_REFUND_MS,
  PLUS_REFUND_MS,
  SELF_PACED_REFUND_MS,
  TRIAL_DAYS,
} from "@foxing/core/billing/config";
import { contactSection } from "~/components/contact-section";
import { PageShell } from "~/components/page-shell";
import { LegalDoc, type LegalSection } from "capsomer/react/legal-doc";
import "capsomer/legal-doc.css";
import { Container } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { LEGAL_EMAIL } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/terms";

const UPDATED = "2026-12-24";

/** A small whole number as the terms write it. */
const inWords = (n: number) =>
  ["none", "one", "two", "three", "four", "five", "six", "seven"][n] ?? String(n);
const REFUND_DAYS = inWords(SELF_PACED_REFUND_MS / 86_400_000);
const PLUS_REFUND_DAYS = inWords(PLUS_REFUND_MS / 86_400_000);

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
        consenting to data processing, you must meet that age instead. You must be 18 or older to
        pay for anything on Foxing, to lead a paid read, or to share your email address with a
        leader.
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
        <p>
          Don't post anything illegal, hateful, threatening, obscene, or spammy, and don't share
          private information or work that isn't yours.
        </p>
        <p>
          A word filter checks what you share. An AI model also reads posts, shared notes, reviews,
          and messages before others see them, and hides one it is unsure about until a person looks
          at it. You can report any post, note, or person, and block anyone. Foxing removes what
          breaks these rules and can suspend or close the account behind it.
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
          You must be 18 or over to pay a writer. A membership renews each month at the price you
          joined at until you stop it, and it then lasts to the end of the month you paid for. You
          can have a month's payment back if no chapter has opened since you paid it. A one-time
          support payment buys nothing and is returned only if the writer returns it.
        </p>
        <p>
          A finished ebook you buy from a writer is yours to read on Foxing and to download, even if
          the writer later takes it down or leaves Foxing. You can have your money back within{" "}
          {REFUND_DAYS} days if you have finished no more than one chapter. If Foxing has to take
          the book down, you can no longer open it here and can have your money back at any time.
        </p>
        <p>
          The writer receives what you pay, less the card fee and Foxing's share of what is left:{" "}
          {100 - BOOK_SHARE_PERCENT}% of a finished ebook, and {100 - LEADER_SHARE_PERCENT}% of a
          membership or a support payment. Prices do not include sales tax. Foxing collects the
          sales tax due on what readers pay through Foxing and sends it to the state, so writers do
          not. A writer in Texas may still need their own sales tax permit.
        </p>
        <p>
          If you share your email with a writer, the writer has it and may write to you outside
          Foxing. You can stop sharing it, but Foxing cannot take back a copy already downloaded.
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
        The books in Foxing's own catalog that you can read here are public-domain editions,
        primarily from Standard Ebooks and Project Gutenberg, on the web and in the app. Foxing also
        lists other books, with links to where you can get them. Where copyright applies, we honor
        it. Dictionary definitions come from Wiktionary, shortened, and are shared under the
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
        canceled. Your first Plus subscription starts with a {inWords(TRIAL_DAYS)}-day free trial.
        You are charged when it ends unless you cancel first, and canceling before then costs
        nothing. You can cancel any time from settings. Refunds are at our discretion within{" "}
        {PLUS_REFUND_DAYS} days of a charge.
      </p>
    ),
  },
  {
    id: "paid-reads",
    title: "Paid reads",
    body: (
      <>
        <p>
          Some reads are paid. The leader sets the price of a seat. A seat is yours alone, for that
          one read. You buy it on foxing.app from Foxing LLC, which takes the payment through
          Stripe. The price shown is the price you pay, plus any tax the law adds. A monthly seat
          renews each month until you cancel it.
        </p>
        <p>Refunds:</p>
        <ul>
          <li>
            A seat paid for once in a read with dated chapters: in full, for any reason, until the
            read's second chapter opens.
          </li>
          <li>
            A read at your own pace: in full for {REFUND_DAYS} days after each payment, if you have
            finished no more than one chapter since you paid.
          </li>
          <li>
            A monthly seat in a read with dated chapters: the month just paid, if no chapter has
            opened since you paid. If the leader cancels the read, finishes it before its last
            chapter opens, or removes you, you get back the same and no more.
          </li>
          <li>
            If the leader cancels a read with dated chapters, finishes it before its last chapter
            opens, or removes you, all after its second chapter opens, a seat paid for once gets
            back the share for the chapters that had not opened.
          </li>
          <li>
            If the leader cancels a read at your own pace, or removes you, you get all your money
            back if you have finished no more than one chapter. After that you get back the share
            for the chapters you had not finished. A monthly seat gets back the whole month in its
            first {REFUND_DAYS} days, and its unused days after that.
          </li>
          <li>
            If the leader ends a read at your own pace within {FINISH_REFUND_MS / 86_400_000} days
            of your payment, you are refunded the same way.
          </li>
        </ul>
        <p>
          Otherwise a seat is not refunded, unless the leader chooses to refund it or the law says
          it must be. A seat refunded in full ends. Refunds go back to the card that paid.
        </p>
      </>
    ),
  },
  {
    id: "leading-a-paid-read",
    title: "Leading a paid read",
    body: (
      <>
        <p>
          To lead a paid read you must be 18 or older, live in the United States, and set up payouts
          with Stripe, which checks who you are. Stripe's own terms apply to that account.
        </p>
        <ul>
          <li>
            The payment company's fee comes out of each payment first. You get{" "}
            {LEADER_SHARE_PERCENT}% of what is left and Foxing keeps {100 - LEADER_SHARE_PERCENT}%.
          </li>
          <li>
            Foxing pays you once a month when you are owed ${MIN_PAYOUT_CENTS / 100} or more. A
            smaller amount waits, but is paid at least once a year, and when you delete your
            account.
          </li>
          <li>
            When a seat is refunded, your share of it is taken back, and so is the payment company's
            fee on that seat, which it does not return.
          </li>
          <li>
            If a reader disputes a charge with their bank, your share is held until the bank
            decides. If the bank sides with the reader, the seat is treated as refunded and you also
            bear the bank's ${DISPUTE_FEE_CENTS / 100} dispute fee.
          </li>
          <li>What you owe beyond your balance comes out of your later earnings.</li>
          <li>You report and pay your own taxes. You are not Foxing's employee or agent.</li>
          <li>You can hand a paid read only to a co-leader who has payouts set up.</li>
        </ul>
        <p>As a leader you agree to:</p>
        <ul>
          <li>describe the read honestly: the book, the dates, the price, and what readers get;</li>
          <li>lead it as described, and tell readers before any change;</li>
          <li>use only books and other material you have the right to share;</li>
          <li>keep the money on Foxing, and not ask readers to pay for the read anywhere else;</li>
          <li>
            use a reader's email address, where they chose to share it, only for that read, and
            never sell it, pass it on, or keep using it after the read ends;
          </li>
          <li>remove what breaks these terms in your read;</li>
          <li>never ask a reader under 18 for private contact, on Foxing or anywhere else.</li>
        </ul>
        <p>
          Foxing can refuse or close a paid read that breaks these terms or the law, remove its
          leader, and refund its seats. Foxing can change the {LEADER_SHARE_PERCENT}% share or the
          payout rules for reads that start after it gives leaders 30 days' notice; reads already
          open keep the terms they started with.
        </p>
      </>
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
    description:
      "The agreement for using Foxing: your account, what you post, paid reads, books you bring, and the catalog.",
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
