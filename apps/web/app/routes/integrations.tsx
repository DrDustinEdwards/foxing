import { Link } from "capsomer/react/link";
import { GuidePage, Prose, Section } from "~/components/guide-page";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/integrations";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Integrations",
    description:
      "Use Foxing in Chrome and in Claude, ChatGPT, and Grok. Your place, your shelves, and your notes go with you.",
    pathname: location.pathname,
  });
}

/** Every place Foxing works outside its own pages. A new one gets its entry here, and the footer keeps its one link. */
const INTEGRATIONS = [
  {
    id: "chrome",
    name: "Chrome",
    to: "/extension",
    link: "Foxing for Chrome",
    text: "A free extension that reads your own ebooks in Chrome. It saves the books and quotes you find around the web to your shelf and your book club.",
  },
  {
    id: "ai-apps",
    name: "Claude, ChatGPT, and Grok",
    to: "/connector",
    link: "Foxing for Claude, ChatGPT, and Grok",
    text: "Connect Foxing to the AI app you already use. Say what page you are on, and Foxing saves your place and tells your AI how far you have read.",
  },
  {
    id: "grok-bot",
    name: "Foxing Reader for Grok",
    to: "/foxing-reader",
    link: "Foxing Reader for Grok",
    text: "A free Grok bot that plans a short reading a day for any book and answers your questions without spoilers.",
  },
];

export default function Integrations() {
  return (
    <GuidePage
      title="Integrations"
      intro={<Prose>Foxing goes where you read and where you talk about books.</Prose>}
      anchors={INTEGRATIONS.map((i) => ({ href: `#${i.id}`, label: i.name }))}
    >
      {INTEGRATIONS.map((i) => (
        <Section key={i.id} id={i.id} heading={i.name}>
          <Prose>{i.text}</Prose>
          <Prose>
            <Link to={i.to} className="link">
              {i.link}
            </Link>
          </Prose>
        </Section>
      ))}
    </GuidePage>
  );
}
