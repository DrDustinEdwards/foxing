// A line to copy on a page that sends no React (components/copy-line.tsx). The button shows once it can work.
export default function start(el: HTMLElement): void {
  const line = el.querySelector("code");
  const button = el.querySelector("button");
  const status = el.querySelector("[role='status']");
  if (!line || !button || !status) return;
  button.hidden = false;
  button.addEventListener("click", () => {
    // Wrapped, so a browser with no clipboard says so too.
    void (async () => navigator.clipboard.writeText(line.textContent))().then(
      () => (status.textContent = "Copied."),
      () =>
        (status.textContent = "Your browser did not allow the copy. Select the line and copy it."),
    );
  });
}
