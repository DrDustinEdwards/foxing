import { useEffect, useRef } from "react";
import start from "~/islands/note-demo";
import { notesAhead } from "~/lib/notes-ahead";

// A page of Persuasion with the note a friend left beside one of its lines; no reader on Foxing wrote these notes.
/** Each chapter's height, in the steps styles/blocks.css draws. */
const BARS = [4, 3, 4, 3, 4, 5, 5, 4, 4, 5, 4, 6, 4, 4, 4, 4, 5, 5, 4, 5, 7, 6, 7, 3];
/** The line each note is about, as the book has it (Standard Ebooks' text): the words before the marked ones, the marked ones, and the rest. */
const NOTES = [
  {
    chapter: 1,
    who: "Jo",
    line: [
      "Sir Walter Elliot, of Kellynch Hall, in Somersetshire, was a man who, ",
      "for his own amusement, never took up any book but the Baronetage;",
      " there he found occupation for an idle hour, and consolation in a distressed one;",
    ],
    said: "Sir Walter reads his own entry in the Baronetage for fun. I know this man.",
  },
  {
    chapter: 4,
    who: "Maya",
    line: [
      "Anne Elliot, with all her claims of birth, beauty, and mind, ",
      "to throw herself away at nineteen;",
      " involve herself at nineteen in an engagement with a young man, who had nothing but himself to recommend him",
    ],
    said: "Eight years ago she was nineteen and they talked her out of him. I am already furious.",
  },
  {
    chapter: 7,
    who: "Priya",
    line: [
      "“Captain Wentworth is not very gallant by you, Anne, though he was so attentive to me. Henrietta asked him what he thought of you, when they went away, and he said, ",
      "‘You were so altered he should not have known you again.’",
      "”",
    ],
    said: "Mary repeats this to her face. I would have left the room.",
  },
  {
    chapter: 9,
    who: "Maya",
    line: [
      "someone was taking him from her, though he had bent down her head so much, that his little sturdy hands were unfastened from around her neck, and ",
      "he was resolutely borne away, before she knew that Captain Wentworth had done it.",
      " Her sensations on the discovery made her perfectly speechless.",
    ],
    said: "He lifts the kid off her back and does not say one word. I had to put my phone down.",
  },
  {
    chapter: 10,
    who: "Priya",
    line: [
      "She turned through the same gate, but could not see them. Anne found a nice seat for her, on a dry sunny bank, ",
      "under the hedgerow, in which she had no doubt of their still being,",
      " in some spot or other.",
    ],
    said: "The hedge. She cannot leave, and she has to hear all of it.",
  },
  {
    chapter: 12,
    who: "Priya",
    line: [
      "He advised her against it, thought the jar too great; but no, he reasoned and talked in vain, she smiled and said, “I am determined I will:” he put out his hands; she was too precipitate by half a second, ",
      "she fell on the pavement on the Lower Cobb, and was taken up lifeless!",
      " There was no wound, no blood, no visible bruise;",
    ],
    said: "Louisa. The steps. I gasped on the train.",
  },
];

/** Where you stand until you drag. */
const START = 8;

/** The last note the reader has reached: the one whose page shows. */
const shown = (chapter: number) => NOTES.filter((n) => n.chapter <= chapter).at(-1)?.chapter;

/**
 * The home page's book club: drag through the book, and the page turns to each friend's note as you reach its chapter.
 * The server draws every page and islands/note-demo.ts turns them: /site.js starts it on the home page itself, and React
 * does where a link on a hydrated page (sign in, search) brought the reader here.
 */
/** One page of the book with the line a friend marked and what they wrote beside it. */
function NotePage({ note: n, shut }: { note: (typeof NOTES)[number]; shut?: boolean }) {
  return (
    <article
      className="fx-block fx-home-page"
      data-chapter={n.chapter}
      data-shut={shut || undefined}
    >
      <p className="cap-spread fx-small-dim">
        <span>Persuasion</span>
        <span>Chapter {n.chapter}</span>
      </p>
      <blockquote>
        {n.line[0]}
        <mark>{n.line[1]}</mark>
        {n.line[2]}
      </blockquote>
      <p>
        <small>{n.who}</small>
        {n.said}
      </p>
    </article>
  );
}

/** The page the demo opens on, standing still: a picture of a shared note where the demo itself is not running. */
export function NoteSample({ ahead }: { ahead?: boolean }) {
  const note = NOTES.find((n) => n.chapter === shown(START));
  return note ? (
    <div className="fx-home-demo">
      <NotePage note={note} />
      {ahead ? (
        <p className="fx-block" data-tone="quiet">
          {notesAhead(NOTES.filter((n) => n.chapter > START).length)}
        </p>
      ) : null}
    </div>
  ) : null;
}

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
      <div className="fx-home-pages">
        {NOTES.map((n) => (
          <NotePage key={n.chapter} note={n} shut={n.chapter !== shown(START)} />
        ))}
      </div>
      <div className="fx-bars" role="img" aria-label={`The book as ${BARS.length} chapters.`}>
        {BARS.map((h, i) => (
          <i key={i} data-h={h} data-state={i < START ? "read" : "ahead"} />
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
      <p className="fx-block" data-tone="quiet" role="status">
        {notesAhead(NOTES.filter((n) => n.chapter > START).length)}
      </p>
    </figure>
  );
}
