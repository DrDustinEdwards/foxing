import { Link } from "capsomer/react/link";
import { FeatureList, GuidePage, Prose, Section } from "~/components/guide-page";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/guide";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "How to use Foxing",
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
    <GuidePage title="How to use Foxing" anchors={NAV_ANCHORS}>
      <Section id="find" heading="Finding your next book">
        <Prose>
          Every classic here is free to read. You don't need an account to open one. Browse by
          genre, era, length, or author. Or search for a title, an author, a character, or an ISBN.
          Spell a name wrong and search still finds the author.
        </Prose>
        <Prose>
          Search finds books Foxing doesn't carry too. You can still put them on a shelf.{" "}
          <Link to="/own-books" className="link">
            Where to get books
          </Link>{" "}
          shows you shops and libraries.
        </Prose>
        <FeatureList
          items={[
            "See award winners by award",
            "See book club picks by club",
            "Press Ctrl+K or Cmd+K to jump anywhere",
          ]}
        />
      </Section>

      <Section id="read" heading="Reading a book">
        <Prose>
          Open any book and start reading. Foxing saves your place as you go. It does that even
          without an account.
        </Prose>
        <FeatureList
          items={[
            "Select a word to see what it means",
            "Highlight a passage or add a note",
            "Find your highlights and notes in your commonplace book",
          ]}
        />
        <Prose>
          You can read{" "}
          <Link to="/own-books" className="link">
            your own ebooks
          </Link>{" "}
          here too.
        </Prose>
      </Section>

      <Section id="track" heading="Keeping track of your reading">
        <Prose>
          Every book has a shelf button. Pick a shelf and the book shows up in your library.
        </Prose>
        <FeatureList
          items={[
            "Shelves for Want to read, Reading, Finished, Paused, and Abandoned",
            "A diary of what you finished and when",
            "Diary entries you can keep private, share with close friends, or make public",
            "Goals for the year, the month, or the week",
            "Stats for books finished, pages read, your average rating, and your streak",
            "Bring your Goodreads or StoryGraph shelves with you",
          ]}
        />
      </Section>

      <Section id="clubs" heading="Joining a book club">
        <Prose>
          A club reads one book after another. Everyone reads the same book a chapter at a time. You
          see the group's notes on a chapter when you reach it. You can find public clubs on{" "}
          <Link to="/clubs" className="link">
            the Clubs page
          </Link>
          . A private club is by invitation and a member sends you the link.
        </Prose>
        <Prose>Clubs can set meetings. You get a reminder and see who is coming.</Prose>
        <Prose>
          <Link to="/picks" className="link">
            Book club picks
          </Link>{" "}
          are different. They are the books chosen by clubs like Oprah's and Reese's.
        </Prose>
      </Section>

      <Section id="follow" heading="Following other readers">
        <Prose>
          Follow a reader from their public profile. What they read shows up under Friends. A public
          profile shows favorite books, recent reviews, and reading stats. You choose what others
          see in Settings.
        </Prose>
      </Section>

      <Section id="account" heading="Your account and settings">
        <FeatureList
          items={[
            "Edit your profile, email, or username",
            "Switch between light and dark",
            "Choose whether others see your profile and your progress",
            "See your plan or upgrade to Plus",
            "Download your data or delete your account",
          ]}
        />
      </Section>
    </GuidePage>
  );
}
