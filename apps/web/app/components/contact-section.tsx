import type { LegalSection } from "capsomer/react/legal-doc";
import { BUSINESS_ADDRESS, BUSINESS_NAME } from "@dustinedwards/site-runtime/business";

/** The Contact section of a legal page: its email and the mailing address. */
export function contactSection(email: string): LegalSection {
  return {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        {BUSINESS_NAME}
        <br />
        <a href={`mailto:${email}`} className="link">
          {email}
        </a>
        <br />
        {BUSINESS_ADDRESS}
      </p>
    ),
  };
}
