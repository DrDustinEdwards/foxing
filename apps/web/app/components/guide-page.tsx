import { ButtonLink } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import "~/styles/marketing.css";
import "~/styles/guide.css";

/** The frame of the guide pages: the title, a line or two under it, links to the sections, and the way in at the end. */
export function GuidePage({
  title,
  intro,
  anchors,
  footer = true,
  children,
}: {
  title: string;
  intro?: React.ReactNode;
  /** Links to the page's sections; a page that shows one section at a time has its own. */
  anchors?: { href: string; label: string }[];
  /** False on a page whose sections each end with a way in of their own. */
  footer?: boolean;
  children: React.ReactNode;
}) {
  return (
    <PageShell>
      <Container className="measure-prose cap-stack" data-gap="8">
        <PageHeader title={title} />
        {intro}
        {anchors ? <GuideNav anchors={anchors} /> : null}
        {children}
        {footer ? <GuideFooter /> : null}
      </Container>
    </PageShell>
  );
}

function GuideNav({ anchors }: { anchors: { href: string; label: string }[] }) {
  return (
    <nav aria-label="Sections" className="fx-ui fx-guide-row">
      {anchors.map((a) => (
        <a key={a.href} href={a.href} className="fx-guide-link">
          {a.label}
        </a>
      ))}
    </nav>
  );
}

export function Section({
  id,
  heading,
  children,
}: {
  id: string;
  heading: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="cap-stack fx-guide-section" data-gap="5">
      <h2 className="fx-guide-title">{heading}</h2>
      <div className="cap-stack">{children}</div>
    </section>
  );
}

export function Prose({ children }: { children: React.ReactNode }) {
  return <p className="fx-guide-text-2">{children}</p>;
}

export function FeatureList({ items }: { items: string[] }) {
  return (
    <ul className="cap-stack" data-gap="3">
      {items.map((item) => (
        <li key={item} className="fx-guide-row-2">
          <span aria-hidden="true" className="fx-mark">
            &middot;
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** The way in at the end: one main step, then joining where the main step is something else. */
export function GuideFooter({
  label = "Browse the books",
  to = "/books",
}: {
  label?: string;
  to?: string;
}) {
  return (
    <div className="cap-cluster fx-guide-end" data-gap="3">
      <ButtonLink to={to} variant="primary" size="lg">
        {label}
      </ButtonLink>
      {to === "/signup" ? null : (
        <ButtonLink to="/signup" size="lg">
          Join free
        </ButtonLink>
      )}
    </div>
  );
}
