import { Link } from "capsomer/react/link";
import { FeatureList, GuidePage, Prose, Section } from "~/components/guide-page";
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
      "A free Grok bot that helps you finish any book. Tell it where you stopped. It plans a short reading for each day. It never spoils the story unless you ask.",
    pathname: location.pathname,
    image: { url: "/foxing-reader-card.png", width: 2400, height: 1260, type: "image/png" },
    imageAlt:
      "Foxing Reader for Grok. A reader stopped Dracula on page 142. The bot plans 12 pages a day and says they will finish in 23 days.",
  });
}

const NAV_ANCHORS = [
  { href: "#plan", label: "Daily reading" },
  { href: "#ask", label: "Questions" },
  { href: "#classics", label: "Classics" },
  { href: "#next", label: "Next book" },
  { href: "#list", label: "Your books" },
  { href: "#notes", label: "Notes" },
  { href: "#friends", label: "Friends" },
  { href: "#say", label: "What to say" },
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
            the page where you stopped. It plans a short reading for each day until you reach the
            end.
          </Prose>
          <Prose>The Grok Bot app needs its own paid plan.</Prose>
          <p>
            <a href={GROK_BOT} className="cap-btn" data-variant="primary">
              Add to Grok
            </a>
          </p>
        </>
      }
      anchors={NAV_ANCHORS}
    >
      <Section id="plan" heading="Read a little each day">
        <FeatureList
          items={[
            "Read any book on paper, Kindle, or audio.",
            "Start from a page, a Kindle percent, a chapter, or a photo of your page.",
            "Get one reading a day at the time you choose.",
            "Each reading tells you the chapter or pages, how long it is, and one thing to think about.",
            "See the date you will finish.",
            "Start at about 20 minutes a day. Change that any time.",
            "Split a long chapter over several days.",
            "Ask for less on a busy day.",
            "Miss a day without guilt. Your book waits.",
            "It stops after three unanswered readings. Write to it and it starts again.",
            "Pause any time.",
            "Hear the story so far when you come back after a few days.",
            "Give it a library due date. It works out the pages for each day. It reminds you two days before the book is due.",
          ]}
        />
      </Section>

      <Section id="ask" heading="Ask questions without spoilers">
        <FeatureList
          items={[
            "Ask who a character is.",
            "Ask what a passage or a word means.",
            "Get answers from the part of a classic you have read.",
            "Send an EPUB, PDF, or text file you own. It answers from that too. It cannot open a file with a copy lock.",
            "Send a photo of a page or paste a passage from any other book.",
            "Paste your Kindle highlights.",
            "Get a spoiler only when you ask and say yes.",
          ]}
        />
        <Prose>
          It cannot see inside any other book. It knows what you tell it and what you send. It can
          make mistakes.
        </Prose>
      </Section>

      <Section id="classics" heading="Read the classics free">
        <FeatureList
          items={[
            `Choose from more than ${CLASSICS} free classics.`,
            "Open each day’s chapter with one link.",
            "Listen to the chapter read aloud.",
            "Read the chapter in the chat.",
            "Read Les Misérables in a year with one chapter a day.",
            "Follow a path through the Stoics, Homer, Dante, Plato, the Greek tragedies, Shakespeare, or Sherlock Holmes.",
          ]}
        />
        <Prose>
          <Link to="/books" className="link">
            Browse the classics
          </Link>
        </Prose>
      </Section>

      <Section id="next" heading="Find your next book">
        <FeatureList
          items={[
            "Get three picks based on books you liked.",
            "Ask for something short.",
            "Get a message when an author you like has a new book.",
            "See where to buy a book or find it at a library. Foxing may earn from a purchase.",
          ]}
        />
      </Section>

      <Section id="list" heading="Keep track of your books">
        <FeatureList
          items={[
            "Keep a list of books you finished, are reading, and want to read.",
            "Give a book stars and a few words.",
            "Add your books from a photo of your shelf.",
            "Add them from a screenshot of Kindle, Audible, or your library app.",
            "Add them from a Goodreads, StoryGraph, or Libby export.",
          ]}
        />
      </Section>

      <Section id="notes" heading="Save your notes and progress">
        <FeatureList
          items={[
            "Tell it what you think. It saves your own words as notes.",
            "Get a picture of your progress. It can come every Sunday.",
            "Get a PDF of all your notes when you finish a book.",
            "Get a line to share when you finish.",
          ]}
        />
      </Section>

      <Section id="friends" heading="Read with friends">
        <FeatureList
          items={[
            "Invite a friend to read the same pages each day with their own Foxing Reader.",
            "Start a free book club on Foxing. Talk about each chapter with spoilers covered.",
          ]}
        />
      </Section>

      <Section id="say" heading="What to say">
        <FeatureList
          items={[
            "Say “done” when you finish a reading.",
            "Say “just five minutes today” for a shorter one.",
            "Say “read it to me” to hear a classic’s chapter.",
            "Say “send it here” to read a classic’s chapter in the chat.",
            "Say “what should I read next?” for three picks.",
            "Say “add it to my list” to save a book.",
            "Say “show my progress” for a picture.",
            "Say “pause” to stop the daily readings.",
            "Say “what can you do?” to see a short list.",
            "Say “update yourself” to get the newest version.",
          ]}
        />
      </Section>

      <Section id="connect" heading="Connect Foxing">
        <Prose>You need no Foxing account to use the bot. A free one does more.</Prose>
        <FeatureList
          items={[
            "Keep your page and shelves the same on Foxing and in the bot.",
            "Save your notes and stars to Foxing. Only you can see them.",
            "Disconnect any time.",
          ]}
        />
        <Prose>
          <Link to="/connect" className="link">
            Connect your Foxing account
          </Link>
        </Prose>
        <Prose>
          Something not working?{" "}
          <Link to="/support" className="link">
            Get help
          </Link>
        </Prose>
      </Section>
    </GuidePage>
  );
}
