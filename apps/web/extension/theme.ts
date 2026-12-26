// The extension's pages follow the computer's light or dark setting, except while a book is open: the reader's page has its own theme.
const dark = matchMedia("(prefers-color-scheme: dark)");
const follow = () => {
  const page = document.documentElement.dataset;
  if (!page.canvas) page.theme = dark.matches ? "dark" : "light";
};
follow();
dark.addEventListener("change", follow);
