import { Link } from "capsomer/react/link";
import { GuidePage, Prose, Section } from "~/components/guide-page";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/extension";

const CHROME_STORE =
  "https://chromewebstore.google.com/detail/foxing/giahneiapfgjnicjhjfidfnaallloaka";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Foxing for Chrome",
    description:
      "Read EPUB and Kindle books in Chrome, see which books are free to read, and send books and quotes to your Foxing shelf and book club.",
    pathname: location.pathname,
  });
}

const NAV_ANCHORS = [
  { href: "#read", label: "Read" },
  { href: "#tags", label: "Tags" },
  { href: "#save", label: "Save" },
  { href: "#quotes", label: "Quotes" },
  { href: "#privacy", label: "Privacy" },
];

export default function Extension() {
  return (
    <GuidePage
      title="Foxing for Chrome"
      intro={
        <>
          <Prose>
            A free extension for Chrome. It reads your own ebooks, and it sends the books and quotes
            you find around the web to your Foxing shelf and your book club.
          </Prose>
          <p>
            <a href={CHROME_STORE} className="cap-btn" data-variant="primary">
              Add to Chrome
            </a>
          </p>
        </>
      }
      anchors={NAV_ANCHORS}
    >
      <Section id="read" heading="Read your own ebooks">
        <Prose>
          Add an EPUB or Kindle file (MOBI or AZW3) that has no copy lock, and read it in Foxing’s
          reader, with highlights, notes, and a dictionary. The book stays on your computer, and you
          need no account.
        </Prose>
        <Prose>
          <Link to="/own-books" className="link">
            Where to get books without a copy lock
          </Link>
        </Prose>
      </Section>

      <Section id="tags" heading="See what is free to read">
        <Prose>
          Turn on book tags, and book pages on Amazon, Goodreads, and Bookshop show a small tag when
          the book is free to read on Foxing, a celebrity book club pick, or an award winner.
        </Prose>
      </Section>

      <Section id="save" heading="Save a book, and put it to your club’s vote">
        <Prose>
          On a book’s page, press the Foxing button to save the book to your shelf or add it to your
          book club’s list. When the list has two books or more, you can start the vote on what to
          read next.
        </Prose>
        <Prose>On any other page, the button shows what you are reading today.</Prose>
      </Section>

      <Section id="quotes" heading="Keep quotes and Kindle highlights">
        <Prose>
          Select words on any page, right-click, and choose Save quote to Foxing. They go into your{" "}
          <Link to="/commonplace" className="link">
            commonplace book
          </Link>
          , with the page they came from.
        </Prose>
        <Prose>
          On Amazon’s Kindle notebook page, the button brings a book’s highlights and notes into
          your commonplace book. Bringing them in again adds only the new ones.
        </Prose>
      </Section>

      <Section id="privacy" heading="What it can see">
        <Prose>
          The extension reads a page only on the three stores you turn tags on for, and on a page
          where you press its button or use its menu. Nothing about the pages you visit is sent to
          Foxing. A book or a quote is sent when you save it.{" "}
          <Link to="/privacy#chrome" className="link">
            The privacy page has the details
          </Link>
          .
        </Prose>
      </Section>
    </GuidePage>
  );
}
