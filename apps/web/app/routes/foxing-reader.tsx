import { Link } from "capsomer/react/link";
import { GuidePage, Prose, Section } from "~/components/guide-page";
import { CLASSICS } from "~/lib/features";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/foxing-reader";

// The published template (integrations/grok-bot/README.md).
const GROK_BOT = "https://x.ai/bot/_K71Imeoktwus2OLdl5RI";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Foxing Reader for Grok",
    description:
      "A free Grok bot that helps you finish any book. Tell it where you stopped, and it plans a short reading for each day, with no spoilers.",
    pathname: location.pathname,
  });
}

const NAV_ANCHORS = [
  { href: "#plan", label: "Plan" },
  { href: "#ask", label: "Ask" },
  { href: "#listen", label: "Listen" },
  { href: "#connect", label: "Connect" },
];

export default function FoxingReader() {
  return (
    <GuidePage
      title="Foxing Reader for Grok"
      intro={
        <>
          <Prose>
            Finish the book you put down. Foxing Reader is a free bot for the Grok Bot app. Tell it
            the page where you stopped, and it plans a short reading for each day until you reach
            the end.
          </Prose>
          <p>
            <a href={GROK_BOT} className="cap-btn" data-variant="primary">
              Add to Grok
            </a>
          </p>
        </>
      }
      anchors={NAV_ANCHORS}
    >
      <Section id="plan" heading="A little each day">
        <Prose>
          It works with any book on paper, Kindle, or audio. It gives you a finish date and a daily
          reading that fits your time. If you miss a few days, it picks up where you left off.
        </Prose>
        <Prose>
          If you have no book in mind, say “something short” and it will suggest a free classic.
        </Prose>
      </Section>

      <Section id="ask" heading="Ask about the story, with no spoilers">
        <Prose>
          Ask who a character is or what a passage means. It answers from the part you have read. It
          can make mistakes, as any AI can.
        </Prose>
      </Section>

      <Section id="listen" heading="Hear a classic read aloud">
        <Prose>
          More than {CLASSICS} classics are free on Foxing. The bot links each day’s chapter, and it
          can read the chapter to you.{" "}
          <Link to="/books" className="link">
            Browse the classics
          </Link>
          .
        </Prose>
      </Section>

      <Section id="connect" heading="Keep your place on Foxing too">
        <Prose>
          You need no Foxing account to use it. If you have one, you can connect it, and your page,
          shelves, and notes stay the same in both.{" "}
          <Link to="/connect" className="link">
            Connect Grok
          </Link>
          .
        </Prose>
      </Section>
    </GuidePage>
  );
}
