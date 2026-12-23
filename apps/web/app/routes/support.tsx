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

const SAFETY_EMAIL = "safety@foxing.app";
const UPDATED = "2026-12-23";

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
    id: "intimate-pictures",
    title: "Remove an intimate picture",
    body: (
      <>
        <p>
          If an intimate picture or video of you, real or made with AI, is on Foxing without your
          consent, email <Mail to={SAFETY_EMAIL} />. You do not need an account. Tell us:
        </p>
        <ul>
          <li>where it is on Foxing;</li>
          <li>that you did not agree to it being posted;</li>
          <li>how to reach you;</li>
          <li>
            your name, typed as your signature. Someone you have authorized can write for you.
          </li>
        </ul>
        <p>
          Please do not attach the picture. We remove it within 48 hours of a complete request,
          along with any copies we know of.
        </p>
      </>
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
    body: <p>Change or cancel a subscription under Settings.</p>,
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
