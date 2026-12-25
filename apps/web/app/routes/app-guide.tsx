import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { FeatureList, GuideNav, Prose, Section } from "~/components/guide-page";
import { Container, PageHeader } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { requireOpen } from "~/lib/open.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/app-guide";

/** The guide to the phone app, which is not in the stores yet: the page opens with it. */
export function loader() {
  requireOpen("app-guide");
  return null;
}

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Using the Foxing app",
    description:
      "How the Foxing mobile app works: reading offline, highlights and notes, vocabulary, sync, and notifications.",
    pathname: location.pathname,
  });
}

const NAV_ANCHORS = [
  { href: "#reading", label: "Reading" },
  { href: "#highlights", label: "Highlights" },
  { href: "#vocabulary", label: "Vocabulary" },
  { href: "#companion", label: "Companion" },
  { href: "#sync", label: "Sync" },
  { href: "#notifications", label: "Notifications" },
];

export default function AppGuide() {
  return (
    <PageShell>
      <Container className="measure-prose cap-stack" data-gap="8">
        <PageHeader title="Using the Foxing app" />

        <Prose>The app is on the way and not in the stores yet. This is how it works.</Prose>

        <GuideNav anchors={NAV_ANCHORS} />

        <Section id="reading" heading="Reading offline">
          <Prose>
            Open a book from your library and it downloads to your device in a few seconds. Once it
            is on your device, it reads offline, with no connection needed, until you remove the
            download from your library or sign out. Your place is saved every time you leave the
            reader, so you return to exactly where you left off.
          </Prose>
          <FeatureList
            items={[
              "Reading themes: Light, Sepia, Dark, and OLED",
              "Adjustable font size",
              "A chapter list for jumping between chapters",
              "Turn pages by swiping or tapping the screen edges",
            ]}
          />
        </Section>

        <Section id="highlights" heading="Highlights and notes">
          <Prose>
            Tap and drag to select a passage, then pick a color. There are seven colors to sort your
            highlights however you like. Add a note to any highlight. If your profile is public,
            highlights you mark public appear on it.
          </Prose>
        </Section>

        <Section id="vocabulary" heading="Vocabulary lookups">
          <Prose>
            Tap any word to see what it means in that sentence, in that book. Every word you look up
            is saved to your vocabulary with its definition, the sentence you found it in, and the
            book it came from. See the full list at foxing.app/vocabulary, or export it from the
            reader's settings for spreadsheets or flashcards.
          </Prose>
        </Section>

        <Section id="companion" heading="The AI reading companion">
          <Prose>
            Foxing Plus adds an AI companion to the reader. Select a passage to have it explained,
            ask your own question, or get the story so far and who's who. It knows only what you
            have read, so it cannot spoil what comes next.
          </Prose>
        </Section>

        <Section id="sync" heading="Sync across devices">
          <Prose>
            Your account is the same everywhere. Reading position, shelves, highlights, and
            vocabulary sync between your phone and foxing.app. Changes you make offline are queued
            and sync the next time you have a connection, so a book you start on the web continues
            on the app, and the reverse.
          </Prose>
        </Section>

        <Section id="notifications" heading="Notifications">
          <Prose>
            Push notifications keep you current on the reading you care about: replies in your
            clubs, new followers, and a note when you reach a reading goal. Turn them on or off from
            the app settings.
          </Prose>
        </Section>

        <p className="fx-ui-muted">
          New to Foxing?{" "}
          <Link to="/guide" className="link">
            Read the web guide
          </Link>{" "}
          or{" "}
          <Link to="/books" className="link">
            browse the library
          </Link>
          .
        </p>
      </Container>
    </PageShell>
  );
}
