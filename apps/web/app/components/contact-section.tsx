import type { LegalSection } from "capsomer/react/legal-doc";
import {
  BUSINESS_ADDRESS,
  BUSINESS_NAME,
  BUSINESS_PHONE,
  BUSINESS_PHONE_HREF,
} from "@dustinedwards/site-runtime/business";

/** The Contact section of a legal page: its email, phone number, and mailing address. */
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
        <a href={BUSINESS_PHONE_HREF} className="link">
          {BUSINESS_PHONE}
        </a>
        <br />
        {BUSINESS_ADDRESS}
      </p>
    ),
  };
}
