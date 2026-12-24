import { notesAhead } from "../lib/notes-ahead";

// The home page's example club (components/note-demo.tsx): the slider moves you through the book.
export default function start(el: HTMLElement): void {
  const slider = el.querySelector<HTMLInputElement>("input[type='range']");
  const count = el.querySelector("[data-count]");
  const you = el.querySelector("[data-reader='You']");
  const status = el.querySelector("[role='status']");
  if (!slider || !count || !you || !status) return;
  const bars = [...el.querySelectorAll<HTMLElement>(".fx-bars > span")];
  const notes = [...el.querySelectorAll<HTMLElement>("li[data-chapter]")];

  const move = () => {
    const chapter = Number(slider.value);
    bars.forEach((bar, i) => {
      const block = bar.querySelector("i");
      if (block) block.dataset.state = i < chapter ? "read" : "ahead";
    });
    const at = bars[chapter - 1];
    at?.insertBefore(you, at.firstChild);
    for (const note of notes) note.hidden = Number(note.dataset.chapter) > chapter;
    count.textContent = slider.value;
    slider.setAttribute("aria-valuetext", `${chapter} of ${bars.length} chapters read`);
    // Written only when it changes, so a screen reader hears it when a note opens and not on every step.
    const said = notesAhead(notes.filter((n) => n.hidden).length);
    if (status.textContent !== said) status.textContent = said;
  };
  slider.addEventListener("input", move);
  // A browser that comes back to the page puts the slider where it was left.
  move();
}
