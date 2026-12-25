import { BUSINESS_NAME } from "@dustinedwards/site-runtime/business";
import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { HELLO_EMAIL } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/about";
import "~/styles/marketing.css";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "About",
    description: "Foxing is a reading home for the classics.",
    pathname: location.pathname,
  });
}

export default function About() {
  return (
    <PageShell>
      <Container className="measure-prose">
        <PageHeader title="About Foxing" />
        <div className="cap-stack" data-gap="5">
          <p className="fx-about-text">
            Foxing is a reader for the classics. The name comes from the brown spots that bloom on
            the pages of old books, the kind that have been carried, marked, and remembered.
          </p>
          <p className="fx-about-text">
            The catalog is literature in the public domain in the United States, browsable and
            searchable. Track what you're reading, mark what you've finished, and follow the picks
            worth reading, from award winners to celebrity book clubs. Read with other people too,
            in a book club or one book at a time.
          </p>
          <p className="fx-about-text">
            Run by {BUSINESS_NAME}. Email{" "}
            <a href={`mailto:${HELLO_EMAIL}`} className="link">
              {HELLO_EMAIL}
            </a>{" "}
            with anything.
          </p>
        </div>
      </Container>
    </PageShell>
  );
}
