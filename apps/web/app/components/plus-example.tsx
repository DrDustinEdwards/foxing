/** What Plus says about a book: the passage or the question, then its answer. */
const EXAMPLES = [
  {
    asked:
      "The power of doing anything with quickness is always much prized by the possessor, and often without any attention to the imperfection of the performance.",
    label: "In plain English",
    answer:
      "People who do things fast are proud of the speed, and they often miss how sloppy the result is.",
  },
  {
    asked: "Who is Charlotte Lucas? I keep mixing her up with Miss Bingley.",
    label: "As of chapter 10",
    answer:
      "Elizabeth's close friend. She is the sensible eldest daughter of the Lucas family. Miss Bingley is Mr. Bingley's sister.",
  },
];

/** Plus at work in one book. Pricing shows both answers under a heading; Features shows the first as a picture of the thing. */
export function PlusExample({ first = false }: { first?: boolean }) {
  const title = "Plus in Pride and Prejudice";
  return (
    <section
      className="fx-block fx-plus-example"
      aria-labelledby={first ? undefined : "plus-example"}
    >
      {first ? (
        <p className="fx-head" data-size="block">
          {title}
        </p>
      ) : (
        <h2 className="fx-head" data-size="block" id="plus-example">
          {title}
        </h2>
      )}
      <div>
        {EXAMPLES.slice(0, first ? 1 : undefined).map((e) => (
          <figure key={e.label}>
            <blockquote>{e.asked}</blockquote>
            <figcaption>
              <strong>{e.label}</strong>
              {e.answer}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
