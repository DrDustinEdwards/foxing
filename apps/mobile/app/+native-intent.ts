/** Where a link to the website opens here. The app's screens have the site's own addresses, but for a book's text and a thread. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return path
    .replace(/\/read\/(?=[^/])/, "/reader/")
    .replace(/\/reads\/[^/]+\/t\/(?=[^/])/, "/reads/thread/");
}
