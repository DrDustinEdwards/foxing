import type { LegalSection } from "capsomer/react/legal-doc";
import { MAILING_ADDRESS } from "~/lib/origins";

/** The Contact section of a legal page: its email and the mailing address. */
export function contactSection(email: string): LegalSection {
  return {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        <a href={`mailto:${email}`} className="link">
          {email}
        </a>
        <br />
        {MAILING_ADDRESS}
      </p>
    ),
  };
}
