import { ButtonLink } from "capsomer/react/link";
import { FeatureList } from "~/components/guide-page";
import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/integrations";
import "~/styles/integrations.css";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Foxing integrations: Chrome, Claude, ChatGPT, and Grok",
    description:
      "Use Foxing in Chrome and in Claude, ChatGPT, and Grok. Your place, your shelves, and your notes go with you.",
    pathname: location.pathname,
  });
}

/** Every place Foxing works outside its own pages. A new one gets its box here, and the footer keeps its one link. */
const INTEGRATIONS = [
  {
    id: "chrome",
    name: "Foxing for Chrome",
    to: "/extension",
    go: "Get Foxing for Chrome",
    text: "Read your own ebooks in Chrome. Save books and quotes from any page.",
    items: [
      "Open EPUB and Kindle files that have no copy lock",
      "Save a book from any page to your shelf",
      "Send a quote to your book club",
    ],
  },
  {
    id: "ai-apps",
    name: "Foxing for Claude, ChatGPT, and Grok",
    to: "/connector",
    go: "Connect an AI app",
    text: "Talk about your books in the AI app you already use. Say things like these.",
    items: [
      "“I’m on page 212 of The Secret History.”",
      "“Who is Renfield again?”",
      "“Am I on track for my goal this year?”",
    ],
  },
  {
    id: "grok-bot",
    name: "Foxing Reader for Grok",
    to: "/foxing-reader",
    go: "Open Foxing Reader",
    text: "A free Grok bot that plans a short reading for each day. The Grok Bot app needs its own paid plan.",
    items: [
      "Get one reading a day at the time you choose",
      "Ask who a character is",
      "Say “done” when you finish a reading",
    ],
  },
];

export default function Integrations() {
  return (
    <PageShell>
      <Container>
        <PageHeader title="Integrations" />
        <div className="fx-integrations">
          {INTEGRATIONS.map((i, n) => (
            <section
              key={i.id}
              id={i.id}
              className="cap-stack fx-tab-group"
              data-gap="4"
              data-tint={[1, 3, 4][n]}
            >
              <h2>{i.name}</h2>
              <p className="fx-guide-text-2">{i.text}</p>
              <FeatureList items={i.items} />
              <p>
                <ButtonLink to={i.to}>{i.go}</ButtonLink>
              </p>
            </section>
          ))}
        </div>
      </Container>
    </PageShell>
  );
}
