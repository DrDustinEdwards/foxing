import { PageShell } from "~/components/page-shell";
import { FeatureList, GuideFooter, GuideNav, Prose, Section } from "~/components/guide-page";
import { Container, PageHeader } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/guide";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Using Foxing on the web",
    description:
      "How to find books, track your reading, join clubs, and follow other readers on foxing.app.",
    pathname: location.pathname,
  });
}

const NAV_ANCHORS = [
  { href: "#find", label: "Find books" },
  { href: "#read", label: "Read" },
  { href: "#track", label: "Track" },
  { href: "#clubs", label: "Clubs" },
  { href: "#follow", label: "Follow" },
  { href: "#account", label: "Account" },
];

export default function Guide() {
  return (
    <PageShell>
      <Container className="measure-prose cap-stack" data-gap="8">
        <PageHeader title="Using Foxing on the web" />

        <GuideNav anchors={NAV_ANCHORS} />

        <Section id="find" heading="Finding what to read next">
          <Prose>
            The catalog is public-domain literature, free to read and free to browse. No account is
            needed to open a book. Browse by genre, era, or book length, or use search, which groups
            results by book and author and forgives a misspelled author name.
          </Prose>
          <FeatureList
            items={[
              "Literary award winners, organized by award",
              "Celebrity picks, organized by club",
              "Foxing's own Book of the Month",
              "A command palette (Ctrl+K or Cmd+K) for jumping anywhere fast",
            ]}
          />
        </Section>

        <Section id="read" heading="Reading in the browser">
          <Prose>
            Open any book to read it in the web reader. Your place is saved as you go, so you return
            to where you left off. The reader shares your account, so a book you start on the web
            picks up on the mobile app, and the reverse.
          </Prose>
        </Section>

        <Section id="track" heading="Keeping track of your reading">
          <Prose>
            Every book has a shelf selector. Set its status, and it appears in your library.
          </Prose>
          <FeatureList
            items={[
              "Shelf status per book: Want to Read, Reading, Finished, Paused, Abandoned",
              "A reading diary, a dated log of what you finished, with private or public entries",
              "Reading goals: a target per year, month or week that fills in as you finish books",
              "Reading stats: books finished, pages read, average rating, and current streak",
            ]}
          />
        </Section>

        <Section id="clubs" heading="Joining a book club">
          <Prose>
            foxing.app/clubs lists public book clubs. Join any of them from the web. A club reads
            one book after another, and every member gets a seat in the book it is reading. Clubs
            are separate from the celebrity picks at foxing.app/picks and from Foxing's own monthly
            pick. Starting a club is free, and a club can be listed or link only.
          </Prose>
        </Section>

        <Section id="follow" heading="Following other readers">
          <Prose>
            Follow any reader from a public profile, and their activity appears in your home feed. A
            public profile shows favorite books, recent reviews, and reading stats. You control what
            others see from Settings.
          </Prose>
        </Section>

        <Section id="account" heading="Your account and settings">
          <FeatureList
            items={[
              "Edit your profile, change your email or username, and set light or dark mode",
              "Toggle whether your reading profile and progress are visible to others",
              "See your plan and upgrade to Plus",
              "Download your account data as JSON, or delete your account permanently",
            ]}
          />
        </Section>

        <GuideFooter />
      </Container>
    </PageShell>
  );
}
