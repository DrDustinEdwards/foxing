import "capsomer/table.css";
import { Table } from "capsomer/react/table";
import { GuideFooter, Prose, Section } from "~/components/guide-page";
import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import { APPS, CHECKED, ROWS, SOURCES } from "~/lib/compare";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/compare";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Foxing and other reading apps",
    description: "Book clubs, spoilers, notes, and prices, side by side.",
    pathname: location.pathname,
  });
}

export default function Compare() {
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <PageHeader title="Foxing and other reading apps" />
        <Prose>
          Checked {CHECKED}, on each company&rsquo;s own pages. A dash means we found nothing there.
        </Prose>

        <Table
          caption={`Foxing and ${APPS.length - 1} reading apps, feature by feature`}
          captionHidden
          reflow
        >
          <thead>
            <tr>
              <th scope="col">What you get</th>
              {APPS.map((app) => (
                <th key={app} scope="col">
                  {app}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                {row.cells.map((cell, i) => (
                  <td key={APPS[i]} data-label={APPS[i]}>
                    {cell ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>

        <Section id="sources" heading="Sources">
          {SOURCES.map((s) => (
            <Prose key={s.app}>
              {s.app}:{" "}
              {s.links.map(([label, href], i) => (
                <span key={href}>
                  {i > 0 && ", "}
                  <a href={href} className="link" rel="noreferrer nofollow">
                    {label}
                  </a>
                </span>
              ))}
            </Prose>
          ))}
        </Section>

        <GuideFooter />
      </Container>
    </PageShell>
  );
}
