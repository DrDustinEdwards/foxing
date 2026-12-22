// Static, edge-cached. The contact page both app stores ask for: who runs Foxing and how to reach them.
import { LegalDoc, type LegalSection } from "capsomer/react/legal-doc";
import "capsomer/legal-doc.css";
import { Link } from "react-router";
import { contactSection } from "~/components/contact-section";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { HELLO_EMAIL, LEGAL_EMAIL, PRIVACY_EMAIL } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/support";

const UPDATED = "2026-12-22";

function Mail({ to }: { to: string }) {
  return (
    <a href={`mailto:${to}`} className="link">
      {to}
    </a>
  );
}

const SECTIONS: LegalSection[] = [
  contactSection(HELLO_EMAIL),
  {
    id: "report",
    title: "Report a post, note or person",
    body: (
      <p>
        Use Report on the post, note or profile, on the website or in the app. Block on a profile
        hides everything that person writes. If you cannot sign in, email <Mail to={HELLO_EMAIL} />{" "}
        with a link to what you saw.
      </p>
    ),
  },
  {
    id: "account",
    title: "Your account and data",
    body: (
      <p>
        Settings has a download of everything tied to your account.{" "}
        <Link to="/delete-account" className="link">
          Delete your account
        </Link>{" "}
        explains how to remove it. Questions about your data go to <Mail to={PRIVACY_EMAIL} />.
      </p>
    ),
  },
  {
    id: "plus",
    title: "Foxing Plus",
    body: (
      <p>
        If you subscribed on foxing.app, change or cancel it under Settings. If you subscribed in
        the phone app, do that in your Apple or Google account.
      </p>
    ),
  },
  {
    id: "copyright",
    title: "Copyright",
    body: (
      <p>
        If something on Foxing uses your work without permission, email <Mail to={LEGAL_EMAIL} />{" "}
        with the page and what you own.
      </p>
    ),
  },
];

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Support",
    description: "How to reach Foxing, report something, and manage your account.",
    pathname: location.pathname,
  });
}

export default function Support() {
  return (
    <PageShell>
      <Container className="measure-prose">
        <LegalDoc title="Support" updated={UPDATED} sections={SECTIONS} />
      </Container>
    </PageShell>
  );
}
