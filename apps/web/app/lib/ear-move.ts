/** The ear moves the header's mark has, as styles/shell.css numbers them from 0. */
const EAR_MOVES = 4;

/** Gives the header's mark one of its ear moves for this visit of the pointer, never the one before it. */
export function pickEarMove(mark: HTMLElement | SVGElement): void {
  const last = Number(mark.dataset.ear ?? 0);
  mark.dataset.ear = String((last + 1 + Math.floor(Math.random() * (EAR_MOVES - 1))) % EAR_MOVES);
}
