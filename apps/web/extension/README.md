# Foxing for Chrome and Firefox

The browser extension: a reader's own EPUB and Kindle books in Foxing's reader, kept on their computer; tags on store pages; and books, quotes, and Kindle highlights sent to their Foxing shelf, book club, and commonplace book. `CHROMEWEBSTORE.md` is the store listing, with what differs for Firefox.

It is part of the web app, not a workspace of its own: it mounts the site's reader (`app/components/reader`) and uses `@foxing/client`, `@foxing/core`, and Capsomer as the site does.

## Build and load

- `npm run build:extension -w web` builds the store package into `extension/dist`.
- `npm run build:extension -w web -- --site http://localhost:5173` builds one that takes a local Foxing for foxing.app, with a fixed development id.
- `npm run build:extension -w web -- --firefox` builds Firefox's into `extension/dist-firefox`, with the manifest changed in `scripts/build-extension.mjs`. Load it at `about:debugging#/runtime/this-firefox`. With `--site`, give an address with no port: Firefox allows no page by its port, and the requests then go without the reader's sign-in.
- In Chrome, open `chrome://extensions`, turn on Developer mode, choose Load unpacked, and pick `extension/dist`.

## The parts

| File                                                             | What it is                                                                                                                                                           |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reader.html`, `reader.tsx`, `shelf.tsx`, `read.tsx`             | The shelf and the reader. Books are unpacked by `@foxing/core/book-open` into the extension's own files (`books.ts`); `local-api.ts` answers the reader's API calls. |
| `service-worker.ts`                                              | Keeps Foxing's list of books to tag, matches a page's book against it, places the page script, carries requests to foxing.app, and runs the right-click menu.        |
| `page.ts`, `page-book.ts`, `kindle-notebook.ts`                  | The script inside a web page: reads the page's book, selection, or Kindle highlights, and draws the tag.                                                             |
| `popup.html`, `popup.tsx`, `popup-kindle.tsx`, `popup-today.tsx` | The toolbar button's window.                                                                                                                                         |

## How it reaches Foxing

A request from the service worker to foxing.app carries the reader's own sign-in cookie there, so the extension has no sign-in of its own and keeps no token. The extension's pages send their API calls through the worker (`worker-api.ts`).

## Tests

`npx playwright test e2e/extension --project=public` (in `apps/web`) builds a test package and runs it in Chromium. A small server stands in for foxing.app, and each store page is written by the test: no store is asked for anything. A test cannot answer Chrome's permission question, press the toolbar button, or open the right-click menu, so the test package has its pages allowed from the start (`--allow`), the button's window is opened as a tab, and the worker is told the menu was pressed.

Check by hand before a release, in Chrome with the package loaded: the toolbar button on a store page with tags off, Turn on book tags, the right-click menu, and Amazon's Kindle notebook.
