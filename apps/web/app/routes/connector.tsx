import { Link } from "capsomer/react/link";
import { FeatureList, GuidePage, Prose, Section } from "~/components/guide-page";
import { CLASSICS } from "~/lib/features";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/connector";

const ADDRESS = "https://foxing.app/mcp";
const ASK_LINE =
  "Before you tell me anything about a book’s story, check Foxing for how far I have read.";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Foxing for Claude, ChatGPT, and Grok",
    description:
      "Connect Foxing to the AI app you use. Tell it what page you are on. Foxing saves your place and tells your AI how far you have read.",
    pathname: location.pathname,
  });
}

const NAV_ANCHORS = [
  { href: "#connect", label: "Connect" },
  { href: "#tell", label: "Tell it to check" },
  { href: "#say", label: "What to say" },
  { href: "#spoilers", label: "Spoilers" },
  { href: "#yours", label: "Your account" },
];

export default function Connector() {
  return (
    <GuidePage
      title="Foxing for Claude, ChatGPT, and Grok"
      intro={
        <Prose>
          Talk about your books in the AI app you already use. Say what page you are on. Foxing
          saves your place. It works for books on paper, Kindle, audio, and Foxing.
        </Prose>
      }
      anchors={NAV_ANCHORS}
    >
      <Section id="connect" heading="Connect it once">
        <Prose>Give your AI app this address.</Prose>
        <p>
          <code className="cap-input fx-select-all">{ADDRESS}</code>
        </p>
        <Prose>
          In Claude, open{" "}
          <a className="link" href="https://claude.ai/customize/connectors">
            Connectors
          </a>
          . Choose Add and then Add custom connector. Paste the address.
        </Prose>
        <Prose>
          In Grok, open{" "}
          <a className="link" href="https://grok.com/connectors">
            Connectors
          </a>
          . Choose Custom and then Add a custom connector. Paste the address.
        </Prose>
        <Prose>
          In ChatGPT on the web, open Plugins. Choose the plus button and add a custom MCP server.
          Some plans do not have this.
        </Prose>
        <Prose>In any other app that takes MCP servers, add the address as a remote server.</Prose>
        <Prose>Sign in to Foxing. Choose what the app may do. A Foxing account is free.</Prose>
      </Section>

      <Section id="tell" heading="Tell it to check Foxing first">
        <Prose>
          Your AI app may already know how a famous book ends. In a new chat it can answer from
          memory without checking Foxing. Add this line to the app’s own instructions.
        </Prose>
        <p>
          <code className="cap-input fx-select-all">{ASK_LINE}</code>
        </p>
        <Prose>
          In Claude, open Settings and then Your Claude. Paste the line under Instructions.
        </Prose>
        <Prose>
          In Grok, open Settings and then Customize. Choose Custom, paste the line, and save.
        </Prose>
        <Prose>
          In ChatGPT, open Settings and then Personalization. Paste the line under Custom
          instructions and save.
        </Prose>
      </Section>

      <Section id="say" heading="What to say">
        <FeatureList
          items={[
            "“I’m on page 212 of The Secret History.”",
            "“I finished chapter 9 of Dracula.”",
            "“I’m three hours into Dune.”",
            "“What should I read tonight?”",
            "“Who is Renfield again?”",
            "“Read me the next chapter of Frankenstein.”",
            "“What did I write about grief?”",
            "“Add Middlemarch to my list.”",
            "“I finished it. Four and a half stars.”",
            "“Am I on track for my goal this year?”",
            "“When does my book club meet?”",
            "“What should I read next?”",
          ]}
        />
        <Prose>
          Foxing has the full text of more than {CLASSICS} free classics. It gives your AI app your
          place in other books but not their text.
        </Prose>
      </Section>

      <Section id="spoilers" heading="It knows where you stopped">
        <Prose>
          Foxing tells your AI app how far you have read. It asks the app not to go past that place.
          Foxing holds back a classic’s text past your place until you ask for more.
        </Prose>
        <Prose>
          The app keeps to this best once you have told it to check Foxing first. It can still make
          mistakes.
        </Prose>
      </Section>

      <Section id="yours" heading="You stay in charge">
        <FeatureList
          items={[
            "Choose whether the app can make changes or only look.",
            "Notes and stars it saves are private to you.",
            "Shelf changes follow your own privacy settings.",
            "It cannot delete anything.",
            "It never sees your messages or payments.",
            "It never gets the text of an ebook you uploaded.",
            "It sees the names and dates of your clubs. It never sees what other members write.",
          ]}
        />
        <Prose>
          Turn it off at any time in{" "}
          <Link to="/settings" className="link">
            Settings
          </Link>
          . It stops at once. Read what Foxing shares in the{" "}
          <Link to="/privacy#connected" className="link">
            Privacy Policy
          </Link>
          .
        </Prose>
        <Prose>
          Want a reading plan and a daily reminder in Grok? Try{" "}
          <Link to="/foxing-reader" className="link">
            Foxing Reader
          </Link>
          .
        </Prose>
      </Section>
    </GuidePage>
  );
}
