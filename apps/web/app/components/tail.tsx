/** The white tip of the fox's tail, the brand's own shape (design system 05). Never redrawn, cropped, or turned. */
const TIP =
  "M163 82C206 62 233 25 279 25Q304 25 329 35C277 48 288 137 159 137Q202 119 214 75Q191 82 163 82Z";

export function TailTip() {
  return (
    <svg className="fx-tail-tip" viewBox="150 18 188 126" aria-hidden="true">
      <path fill="#fff" d={TIP} />
    </svg>
  );
}

/**
 * The tail on a fox field: a bookmark ribbon hanging from the top edge with the tip on it where the field has room, and
 * the tip alone in the bottom corner where it has none (styles/blocks.css decides by the field's width).
 */
export function TailBookmark() {
  return (
    <span className="fx-tail-bookmark" aria-hidden="true">
      <TailTip />
    </span>
  );
}
