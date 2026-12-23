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
            A read with dated chapters: in full, for any reason, until its second chapter opens.
          </li>
          <li>
            A read at your own pace: in full for seven days, if you have finished no more than one
            chapter.
          </li>
          <li>A monthly seat: the month just paid, if no chapter has opened in it.</li>
          <li>
            If the leader cancels the read or removes you after that, you get back the share for the
            chapters that had not opened.
          </li>
        </ul>
        <p>
          Otherwise a seat is not refunded, except where the law says it must be. A refunded seat
          ends. Refunds go back to the card that paid.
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
            The payment company's fee comes out of each payment first. You get 90% of what is left
            and Foxing keeps 10%.
          </li>
          <li>
            Foxing pays you once a month when you are owed $50 or more. A smaller amount waits, but
            is paid at least once a year, and when you delete your account.
          </li>
          <li>
            When a seat is refunded, your share of it is taken back, and so is the payment company's
            fee on that seat, which it does not return.
          </li>
          <li>
            If a reader disputes a charge with their bank, your share is held until the bank
            decides. If the bank sides with the reader, the seat is treated as refunded and you also
            bear the bank's $15 dispute fee.
          </li>
          <li>What you owe beyond your balance comes out of your later earnings.</li>
          <li>You report and pay your own taxes. You are not Foxing's employee or agent.</li>
          <li>You can hand a paid read only to a co-leader who has payouts set up.</li>
        </ul>
        <p>As a leader you agree to:</p>
        <ul>
          <li>describe the read honestly: the book, the dates, the price and what readers get;</li>
          <li>lead it as described, and tell readers before any change;</li>
          <li>use only books and other material you have the right to share;</li>
          <li>keep the money on Foxing, and not ask readers to pay for the read anywhere else;</li>
          <li>
            use a reader's email address, where they chose to share it, only for that read, and
            never sell it, pass it on or keep using it after the read ends;
          </li>
          <li>remove what breaks these terms in your read;</li>
          <li>never ask a reader under 18 for private contact, on Foxing or anywhere else.</li>
        </ul>
        <p>
          Foxing can refuse or close a paid read that breaks these terms or the law, remove its
          leader, and refund its seats. Foxing can change the 90% share or the payout rules for
          reads that start after it gives leaders 30 days' notice; reads already open keep the terms
          they started with.
        </p>
      </>
    ),
  },
  {
    id: "club-money",
    title: "Club dues, meetings, gifts, and donations",
    body: (
      <>
        <p>You must be 18 or older to pay. Prices are what you pay, plus any tax the law adds.</p>
        <ul>
          <li>
            <strong>Dues.</strong> A club may charge dues by the month or by the year. They renew
            until you cancel. You can have them back in full for seven days. After that, you get
            back the unused days only if the leader removes you or closes the club. If you leave the
            club yourself, your dues stop and the rest is not refunded.
          </li>
          <li>
            <strong>Meeting tickets.</strong> Buying the ticket says you are going. You get it back
            in full if you say you are not going, or leave the club, before the meeting begins, and
            whenever the meeting is called off.
          </li>
          <li>
            <strong>Shared costs.</strong> A leader or host may ask the people coming to share a
            real cost, such as a room, and must state the whole cost and what it is for. Together
            the shares never come to more than the cost. A share is returned in full on the same
            terms as a ticket.
          </li>
          <li>
            <strong>Gifts.</strong> You can pay for someone else's seat in a read, or for a month or
            a year of a club's dues. They take it by opening the gift's link. A gift never renews.
            You can have your money back until it is taken, and not after. Gifted dues start the day
            the gift is taken.
          </li>
          <li>
            <strong>Donations.</strong> You can give a club or read from $1 to $500. A donation buys
            nothing, and only the leader can return it. It is not a charitable gift and is not
            tax-deductible.
          </li>
        </ul>
        <p>
          What you pay goes to the leader. The payment company's fee comes out first. The leader
          then gets 90% of dues, tickets, gifts, and donations, and Foxing keeps 10%. Foxing keeps
          nothing of a shared cost.
        </p>
        <p>
          A leader needs payouts set up before a club or meeting can take money. A ticket price or
          shared cost cannot change once someone has paid for it. Refunds, disputes, and payouts
          work as in "Leading a paid read".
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
