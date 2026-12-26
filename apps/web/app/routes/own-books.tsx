import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { GuideFooter, GuideNav, Prose, Section } from "~/components/guide-page";
import { Container, PageHeader } from "~/components/ui";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/own-books";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Where can I get books?",
    description:
      "Shops that sell ebooks you can read in Foxing, and how to bring in a book from Amazon, Kobo, or your library.",
    pathname: location.pathname,
  });
}

const NAV_ANCHORS = [
  { href: "#shops", label: "Shops" },
  { href: "#amazon", label: "Amazon" },
  { href: "#kobo", label: "Kobo" },
  { href: "#library", label: "Library" },
  { href: "#add", label: "Add it" },
];

const SHOPS = [
  {
    name: "Bookshop.org",
    href: "https://bookshop.org/lists/drm-free-ebooks",
    text: "keeps a list of ebooks without a copy lock, and your purchase supports local bookstores.",
  },
  {
    name: "Smashwords",
    href: "https://www.smashwords.com/",
    text: "sells independent authors, without copy locks.",
  },
  {
    name: "Baen Free Library",
    href: "https://www.baen.com/categories/free-library.html",
    text: "gives away science fiction and fantasy.",
  },
];

export default function OwnBooks() {
  return (
    <PageShell>
      <Container className="measure-prose cap-stack" data-gap="8">
        <PageHeader title="Where can I get books?" />
        <Prose>
          The classics in{" "}
          <Link to="/books" className="link">
            our catalog
          </Link>{" "}
          are free and open in one tap. You can also add your own ebooks, as long as they have no
          copy lock (DRM). A locked book opens only in the app of the shop or library it came from.
        </Prose>
        <GuideNav anchors={NAV_ANCHORS} />

        <Section id="shops" heading="Shops with unlocked books">
          <ul className="cap-stack" data-gap="3">
            {SHOPS.map((shop) => (
              <li key={shop.name} className="fx-guide-text-2">
                <a href={shop.href} className="link">
                  {shop.name}
                </a>{" "}
                {shop.text}
              </li>
            ))}
          </ul>
          <Prose>Choose EPUB when a shop offers more than one kind of file.</Prose>
        </Section>

        <Section id="amazon" heading="Books you bought on Amazon">
          <Prose>
            Some Kindle books can be downloaded, when the author or publisher allows it. Most from
            the largest publishers cannot, and neither can Kindle Unlimited loans.
          </Prose>
          <Steps
            steps={[
              "On Amazon's website, open Manage Your Content and Devices.",
              "Find the book and look for a choice to download it as an EPUB. If there is none, the book is locked.",
              "Download the EPUB, then add it to Foxing.",
            ]}
          />
        </Section>

        <Section id="kobo" heading="Books you bought on Kobo">
          <Steps
            steps={[
              "On kobo.com, open My Account, then My Books.",
              "Open the Actions menu beside the book, and choose Download.",
              "If you get an EPUB, add it to Foxing. A file ending in .acsm means the book is locked.",
            ]}
          />
        </Section>

        <Section id="library" heading="Books from your library">
          <Prose>
            Most library ebooks are locked, so keep reading those in Libby. If your library's
            OverDrive site lists a book as Open EPUB, you can download it and add it here. Remove it
            when your loan ends.
          </Prose>
        </Section>

        <Section id="add" heading="Add the book to Foxing">
          <Steps
            steps={[
              "Open your library on Foxing.",
              "Choose Add your own book, and pick the file. On a computer, you can drop it on the page.",
              "Start reading. The book is private to you.",
            ]}
          />
          <Prose>
            Foxing takes EPUB and Kindle files (MOBI or AZW3) up to 40 MB. It does not take PDFs.
          </Prose>
          <p>
            <Link to="/library" className="link">
              Go to your library
            </Link>
          </p>
        </Section>

        <GuideFooter />
      </Container>
    </PageShell>
  );
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="cap-stack fx-steps" data-gap="3">
      {steps.map((step) => (
        <li key={step} className="fx-guide-text-2">
          {step}
        </li>
      ))}
    </ol>
  );
}
