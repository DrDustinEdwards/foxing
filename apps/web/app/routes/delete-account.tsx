// Static, edge-cached. The public page Google Play requires: how to delete a Foxing account without the app.
import { LegalDoc, type LegalSection } from "capsomer/react/legal-doc";
import "capsomer/legal-doc.css";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { PRIVACY_EMAIL } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/delete-account";

const UPDATED = "2026-12-23";

const SECTIONS: LegalSection[] = [
  {
    id: "how",
    title: "How to delete it",
    body: (
      <ol>
        <li>
          Sign in and open{" "}
          <Link to="/settings" className="link">
            Settings
          </Link>
          , on this website or in the Foxing app.
        </li>
        <li>Choose Delete account and confirm.</li>
      </ol>
    ),
  },
  {
    id: "cannot-sign-in",
    title: "If you cannot sign in",
    body: (
      <p>
        Email{" "}
        <a href={`mailto:${PRIVACY_EMAIL}`} className="link">
          {PRIVACY_EMAIL}
        </a>{" "}
        from the address on the account. Foxing deletes it and replies when that is done.
      </p>
    ),
  },
  {
    id: "plus",
    title: "Foxing Plus",
    body: (
      <p>
        Deleting your account ends your Foxing Plus subscription at once. No further charge is made.
        If you subscribed in the phone app, cancel in your Apple or Google account; Foxing cannot do
        that for you.
      </p>
    ),
  },
  {
    id: "what-is-deleted",
    title: "What is deleted",
    body: (
      <p>
        Your profile, library, the books you uploaded, reading history, highlights, notes, posts,
        goals, AI conversations, and sign-in records, at once and for good. A club you created
        passes to the member you choose, or is deleted if it has no one else. If others answered a
        discussion you started, its title stays without your name. Meetings and polls you made for a
        club stay with the club.
      </p>
    ),
  },
  {
    id: "what-is-kept",
    title: "What is kept",
    body: (
      <p>
        Records of payments stay with Stripe, Apple, or Google, which took them. Foxing keeps its
        own record of each payment with your account removed from it, and for a paid read the number
        of chapters you had finished, which decides what a refund returns. If a child safety report
        involves your account, Foxing keeps a copy of it, with your account details, until a person
        settles it or, if it was sent to the national child safety center, for one year from that
        day, as the law requires. A report about you that is still waiting is kept until it is
        answered, and for up to a year after that. While police, a court, or an audit needs a
        report, Foxing keeps it longer, with the account details of the people in it. Backup copies
        of Foxing's database made before the deletion are kept, encrypted and private, for up to six
        months. A book or picture you uploaded stays in Foxing's backups for up to four months after
        you delete it.
      </p>
    ),
  },
];

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Delete your account",
    description: "How to delete your Foxing account and what is removed with it.",
    pathname: location.pathname,
  });
}

export default function DeleteAccount() {
  return (
    <PageShell>
      <Container className="measure-prose">
        <LegalDoc title="Delete your Foxing account" updated={UPDATED} sections={SECTIONS} />
      </Container>
    </PageShell>
  );
}
