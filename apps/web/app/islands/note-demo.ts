import { notesAhead } from "../lib/notes-ahead";

// The home page's book club (components/note-demo.tsx): the slider moves you through the book.
export default function start(el: HTMLElement): void {
  const slider = el.querySelector<HTMLInputElement>("input[type='range']");
  const count = el.querySelector("[data-count]");
  const status = el.querySelector("[role='status']");
  if (!slider || !count || !status) return;
  const bars = [...el.querySelectorAll<HTMLElement>(".fx-bars > i")];
  const pages = [...el.querySelectorAll<HTMLElement>("[data-chapter]")];
  const at = (page: HTMLElement) => Number(page.dataset.chapter);

  const move = () => {
    const chapter = Number(slider.value);
    bars.forEach((bar, i) => {
      bar.dataset.state = i < chapter ? "read" : "ahead";
    });
    // The page turns to the last note reached; the notes past it stay shut.
    const reached = pages.filter((page) => at(page) <= chapter).at(-1);
    for (const page of pages) page.toggleAttribute("data-shut", page !== reached);
    count.textContent = slider.value;
    slider.setAttribute("aria-valuetext", `${chapter} of ${bars.length} chapters read`);
    // Written only when it changes, so a screen reader hears it when a note opens and not on every step.
    const said = notesAhead(pages.filter((page) => at(page) > chapter).length);
    if (status.textContent !== said) status.textContent = said;
  };
  slider.addEventListener("input", move);
  // A browser that comes back to the page puts the slider where it was left.
  move();
}
