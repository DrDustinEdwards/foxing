import { BUSINESS_NAME } from "@dustinedwards/site-runtime/business";
import { ButtonLink, Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { TailTip } from "~/components/tail";
import { Wordmark } from "~/components/wordmark";
import { Container, PageHeader } from "~/components/ui";
import { bookHref } from "~/lib/book-href";
import { staticPageHeaders } from "~/lib/loader.server";
import { HELLO_EMAIL } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/about";
import "~/styles/marketing.css";
import "~/styles/about.css";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "About",
    description: "Foxing is a reading home for the classics.",
    pathname: location.pathname,
  });
}

/** A line from each of three books, as each book has it: the words before the marked ones, the marked ones, and the rest. */
const LINES = [
  {
    slug: "jane-eyre-bronte",
    title: "Jane Eyre",
    chapter: "Chapter 23",
    line: [
      "",
      "I am no bird; and no net ensnares me;",
      " I am a free human being with an independent will, which I now exert to leave you.",
    ],
  },
  {
    slug: "anne-of-green-gables-montgomery",
    title: "Anne of Green Gables",
    chapter: "Chapter 16",
    line: [
      "",
      "I’m so glad I live in a world where there are Octobers.",
      " It would be terrible if we just skipped from September to November, wouldn’t it?",
    ],
  },
  {
    slug: "little-women-alcott",
    title: "Little Women",
    chapter: "Chapter 44",
    line: [
      "Lovely weather so far; I don’t know how long it will last, but ",
      "I’m not afraid of storms, for I’m learning how to sail my ship.",
      "",
    ],
  },
];

export default function About() {
  return (
    <PageShell>
      <Container>
        <div>
          <PageHeader title="About Foxing" />
          <div className="fx-about">
            <div className="cap-stack" data-gap="5">
              <p className="fx-about-text">
                Foxing is where you read and keep track of your books. The classics are free here.
              </p>
              <p className="fx-about-text">
                Read alone or with a club. Nobody can spoil a chapter you haven't reached.
              </p>
              <p className="fx-about-text">
                The name is a bookseller's word. Old pages pick up marks with age and booksellers
                call that foxing. We think it means somebody loved the book.
              </p>
              <p className="fx-about-text">
                Run by {BUSINESS_NAME}. Questions? Write to{" "}
                <a href={`mailto:${HELLO_EMAIL}`} className="link">
                  {HELLO_EMAIL}
                </a>
                .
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
                Just finish the <Wordmark tone="white" label="Foxing" loading="lazy" /> book.
              </p>
              <TailTip />
            </div>
          </div>
          <section className="cap-stack fx-about-lines" data-gap="5">
            <h2 className="fx-head" data-size="block">
              Lines worth marking
            </h2>
            <ul>
              {LINES.map((l, n) => (
                <li key={l.slug}>
                  <Link to={bookHref(l.slug)} data-tint={[1, 3, 4][n]}>
                    <blockquote className="fx-home-passage">
                      {l.line[0]}
                      <mark>{l.line[1]}</mark>
                      {l.line[2]}
                    </blockquote>
                    <span className="cap-spread">
                      <strong>{l.title}</strong>
                      <span>{l.chapter}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Container>
    </PageShell>
  );
}
