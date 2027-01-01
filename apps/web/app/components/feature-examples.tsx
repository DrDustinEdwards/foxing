import { NoteSample } from "~/components/note-demo";
import { PlusExample } from "~/components/plus-example";
import { StatTiles } from "~/components/reading/stat-tiles";
import { ToggleRow } from "~/components/settings/settings-card";

/** The opening of Pride and Prejudice, as the reader sets it. */
const PAGE = [
  "It is a truth universally acknowledged, that a single man in possession of a good fortune must be in want of a wife.",
  "However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered as the rightful property of some one or other of their daughters.",
  "“My dear Mr. Bennet,” said his lady to him one day, “have you heard that Netherfield Park is let at last?”",
  "Mr. Bennet replied that he had not.",
  "“But it is,” returned she; “for Mrs. Long has just been here, and she told me all about it.”",
  "Mr. Bennet made no answer.",
  "“Do you not want to know who has taken it?” cried his wife impatiently.",
  "“You want to tell me, and I have no objection to hearing it.”",
];
/** Three of the catalog's books by their cover paintings (lib/images.ts keeps a cover at 130 and 260 px). */
const SHELF = [
  { slug: "persuasion-austen", title: "Persuasion", author: "Jane Austen" },
  { slug: "jane-eyre-bronte", title: "Jane Eyre", author: "Charlotte Brontë" },
  { slug: "middlemarch-eliot", title: "Middlemarch", author: "George Eliot" },
];
const still = () => undefined;

const EXAMPLES: Record<string, { label: string; show: () => React.ReactNode }> = {
  read: {
    label:
      "The reader open on the first page of Pride and Prejudice, with three minutes left in the chapter.",
    show: () => (
      <div className="fx-block fx-show-reader">
        <p className="cap-spread">
          <span>Close</span>
          <span className="cap-cluster" data-gap="5">
            <span>Contents</span>
            <span>Aa</span>
            <span>Bookmark</span>
          </span>
        </p>
        <div>
          <div>
            {PAGE.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>
        <p className="fx-small-dim">3 minutes left in this chapter</p>
        <i />
      </div>
    ),
  },
  find: {
    label:
      "Three books from the catalog as their cover paintings: Persuasion, Jane Eyre, and Middlemarch.",
    show: () => (
      <ul className="fx-show-shelf">
        {SHELF.map((b) => (
          <li key={b.slug}>
            <img
              className="cover-img"
              src={`/media/covers/art/${b.slug}.jpg.avif?w=260`}
              alt=""
              width={260}
              height={390}
              loading="lazy"
              decoding="async"
            />
            <strong>{b.title}</strong>
            <span className="fx-small-dim">{b.author}</span>
          </li>
        ))}
      </ul>
    ),
  },
  track: {
    label:
      "Reading numbers: a six day streak, 40 books finished, 18,940 pages read, and 412 highlights.",
    show: () => (
      <StatTiles
        tiles={[
          ["current streak", "6 days"],
          ["books finished", "40"],
          ["pages read", "18,940"],
          ["highlights", "412"],
        ]}
      />
    ),
  },
  together: {
    label:
      "A page of Persuasion with one sentence highlighted, and a friend's note about it underneath.",
    show: () => <NoteSample />,
  },
  account: {
    label:
      "Notification settings: alerts and email for your reads and club meetings, and quiet hours.",
    show: () => (
      <div className="cap-stack fx-block" data-gap="4">
        {["Your reads", "Club meetings"].map((label) => (
          <ToggleRow
            key={label}
            label={label}
            caption="Alert"
            checked
            onChange={still}
            second={{ caption: "Email", checked: label === "Your reads", onChange: still }}
          />
        ))}
        <ToggleRow label="Quiet hours" checked onChange={still} />
      </div>
    ),
  },
  plus: {
    label:
      "A hard sentence from Pride and Prejudice, and the same sentence in plain English under it.",
    show: () => <PlusExample first />,
  },
};

/**
 * A tab's example: the part of the site its lines are about, built here from the site's own pieces and sized to the
 * space beside the lines. It is a picture of the thing, so nothing in it can be pressed or tabbed to.
 */
export function FeatureExample({ id }: { id: string }) {
  const example = EXAMPLES[id];
  return example ? (
    <figure className="fx-tab-show" role="img" aria-label={example.label}>
      <div inert>{example.show()}</div>
    </figure>
  ) : null;
}
