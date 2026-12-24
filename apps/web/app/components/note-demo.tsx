import { Avatar } from "capsomer/react/avatar";
import "capsomer/avatar.css";
import { useEffect, useRef } from "react";
import start from "~/islands/note-demo";
import { notesAhead } from "~/lib/notes-ahead";

// An example club reading Persuasion, drawn to show what a note does; no reader on Foxing is in it.
/** Each chapter's height, in the steps styles/blocks.css draws, low enough that a face fits over the longest. */
const BARS = [4, 3, 4, 3, 4, 5, 5, 4, 4, 5, 4, 6, 4, 4, 4, 4, 5, 5, 4, 5, 7, 6, 7, 3];
/** The chapter each friend has reached. */
const FRIENDS: Readonly<Record<number, string>> = { 5: "Jo", 10: "Maya", 14: "Priya" };
const NOTES = [
  {
    chapter: 1,
    who: "Jo",
    said: "Sir Walter reads his own entry in the Baronetage for fun. I know this man.",
  },
  {
    chapter: 4,
    who: "Maya",
    said: "Eight years ago she was nineteen and they talked her out of him. I am already furious.",
  },
  {
    chapter: 7,
    who: "Priya",
    said: "He says she is so altered he would not have known her. And Mary tells her.",
  },
  {
    chapter: 9,
    who: "Maya",
    said: "He lifts the kid off her back and does not say one word. I had to put my phone down.",
  },
  {
    chapter: 10,
    who: "Priya",
    said: "The hedge. She cannot leave, and she has to hear all of it.",
  },
  { chapter: 12, who: "Priya", said: "Louisa. The steps. I gasped on the train." },
];

/** Where you stand until you drag. */
const START = 8;

function Face({ who, size }: { who: string; size?: "sm" }) {
  return (
    <span data-reader={who}>
      <Avatar name={who} fallback={who === "You" ? who : who[0]} size={size} />
    </span>
  );
}

/**
 * The home page's club: drag through the book, and each friend's note opens as you reach its chapter. The server draws
 * every note and islands/note-demo.ts opens and shuts them: /site.js starts it on the home page itself, and React does
 * where a link on a hydrated page (sign in, search) brought the reader here.
 */
export function NoteDemo() {
  const demo = useRef<HTMLElement>(null);
  useEffect(() => {
    if (demo.current) start(demo.current);
  }, []);
  return (
    <figure
      ref={demo}
      className="cap-stack fx-block fx-home-demo"
      data-gap="4"
      data-island="note-demo"
    >
      <figcaption className="fx-small-dim">An example club reading Persuasion.</figcaption>
      <div
        className="fx-bars"
        data-people
        role="img"
        aria-label={`The book as ${BARS.length} chapters. ${Object.entries(FRIENDS)
          .map(([at, who]) => `${who} is on chapter ${at}.`)
          .join(" ")}`}
      >
        {BARS.map((h, i) => (
          <span key={i}>
            {i + 1 === START ? <Face who="You" size="sm" /> : null}
            {FRIENDS[i + 1] ? <Face who={FRIENDS[i + 1]} size="sm" /> : null}
            <i data-h={h} data-state={i < START ? "read" : "ahead"} />
          </span>
        ))}
      </div>
      <div>
        <strong>
          You have read <span data-count>{START}</span> of {BARS.length} chapters.{" "}
          <label htmlFor="note-demo-chapter">Drag to read ahead.</label>
        </strong>
        <input
          id="note-demo-chapter"
          type="range"
          className="fx-home-range"
          min={1}
          max={BARS.length}
          defaultValue={START}
          aria-valuetext={`${START} of ${BARS.length} chapters read`}
        />
      </div>
      <ul className="fx-rows">
        {NOTES.map((n) => (
          <li
            key={n.chapter}
            className="fx-row"
            data-chapter={n.chapter}
            hidden={n.chapter > START}
          >
            <Face who={n.who} />
            <span className="fx-row-main">
              <small>
                {n.who}, chapter {n.chapter}
              </small>
              <span>{n.said}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="fx-block" data-tone="quiet" role="status">
        {notesAhead(NOTES.filter((n) => n.chapter > START).length)}
      </p>
    </figure>
  );
}
