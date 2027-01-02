import { BUSINESS_NAME } from "@dustinedwards/site-runtime/business";
import { catalogRepo } from "@foxing/core";
import { ButtonLink } from "capsomer/react/link";
import { CoverShelf, shelfBooks } from "~/components/cover-shelf";
import { PageShell } from "~/components/page-shell";
import { TailTip } from "~/components/tail";
import { Container, PageHeader } from "~/components/ui";
import { loaderBase, staticPageHeaders } from "~/lib/loader.server";
import { HELLO_EMAIL } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/about";
import "~/styles/marketing.css";
import "~/styles/about.css";

export const headers = staticPageHeaders;

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  // A row of the library, a different one each day.
  const day = await catalogRepo.listDayBooks(db, Math.floor(Date.now() / 86_400_000), 18);
  return { shelf: shelfBooks(day) };
}

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "About",
    description: "Foxing is a reading home for the classics.",
    pathname: location.pathname,
  });
}

export default function About({ loaderData }: Route.ComponentProps) {
  const { shelf } = loaderData;
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="9">
        <div>
          <PageHeader title="About Foxing" />
          <div className="fx-about">
            <div className="cap-stack" data-gap="5">
              <p className="fx-about-text">
                Foxing is where you read and keep track of what you read. The classics are free
                here.
              </p>
              <p className="fx-about-text">
                You can read alone or join a club. Real people run the clubs. Nobody can spoil a
                chapter you haven't reached.
              </p>
              <p className="fx-about-text">
                The name is a bookseller's word. Old pages pick up marks with age and booksellers
                call that foxing. We think it means somebody loved the book.
              </p>
              <p className="fx-about-text">
                Run by {BUSINESS_NAME}. Email{" "}
                <a href={`mailto:${HELLO_EMAIL}`} className="link">
                  {HELLO_EMAIL}
                </a>{" "}
                with anything.
              </p>
              <div className="cap-cluster" data-gap="3">
                <ButtonLink to="/features" variant="primary">
                  What Foxing does
                </ButtonLink>
                <ButtonLink to="/pricing">Pricing</ButtonLink>
                <ButtonLink to="/support">Support</ButtonLink>
              </div>
            </div>
            <div className="fx-fox fx-error-hero">
              <p className="fx-head" data-size="page">
                Just finish the Foxing book.
              </p>
              <TailTip />
            </div>
          </div>
        </div>
        {shelf.length > 0 ? (
          <CoverShelf
            id="library"
            to="/books"
            name="From the library"
            note="These change every day."
            count={shelf.length}
            books={shelf}
            first={false}
          />
        ) : null}
      </Container>
    </PageShell>
  );
}
