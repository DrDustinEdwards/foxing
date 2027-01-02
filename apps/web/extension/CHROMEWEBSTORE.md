# Chrome Web Store listing

Public since December 28, 2026: https://chromewebstore.google.com/detail/foxing/giahneiapfgjnicjhjfidfnaallloaka. Every upload needs a higher `version` in `manifest.json`. Zip the contents of `extension/dist` after `npm run build:extension -w web`.

## Store listing

- **Name:** Foxing
- **Category:** Tools
- **Language:** English (United States)
- **Summary:** Read DRM-free EPUB and Kindle (MOBI, AZW3) ebooks in Chrome, keep notes, and send books you find to your Foxing shelf or book club.
- **Homepage:** https://foxing.app
- **Support:** https://foxing.app/support

**Description**

just finish the foxing book.

Foxing is an EPUB and Kindle ebook reader for Chrome. Read your own ebooks and send the books and quotes you find to Foxing.

Read EPUB, MOBI, and AZW3 files. Add an ebook file that has no copy lock (DRM) and read it in a clean reader with highlights, notes, a dictionary, fonts, and themes. Your books stay on your computer. You need no account.

See what is free to read. Turn on book tags, and book pages on Amazon, Goodreads, and Bookshop show a small tag when the book is free to read on Foxing, a celebrity book club pick, or an award winner.

Save books you find. On a book's page, press the Foxing button to save it to your Foxing shelf as Want to read, Reading, or Finished.

Pick your book club's next read. Add the book to your club's list, then start a ranked vote between the books on it and copy the link for your members.

Keep quotes. Select words on any page, right-click, and choose Save quote to Foxing. They go into your commonplace book with the page they came from.

Bring in your Kindle highlights. On Amazon's Kindle notebook page, press the Foxing button to copy a book's highlights and notes into your commonplace book. Bringing them in again adds only the new ones.

See today's reading. On any other page, the button shows the chapter you are on in each read you have joined.

Foxing is a free reading app at foxing.app, with free classics and book clubs. The shelf, clubs, quotes, and highlights need a free Foxing account. The ebook reader and the tags do not.

Foxing does not remove copy locks (DRM). Foxing is not made by Amazon, Goodreads, or Bookshop. Kindle is a trademark of Amazon.

## Permissions

| Permission                                                            | Why                                                                                                                                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unlimitedStorage`                                                    | Keeps the reader's own ebook files on their computer. One book can be tens of megabytes.                                                                                        |
| `storage`                                                             | Keeps the list of books Foxing has free or marked as picks, downloaded once a day, so a page is checked on the computer.                                                        |
| `activeTab`                                                           | Reads the book's title, author, and ISBN from the page in front, only when the reader presses the toolbar button or the right-click menu.                                       |
| `scripting`                                                           | Puts the script that reads a book page and draws the tag into the page: on the three stores once the reader turns tags on, and on the page in front when they press the button. |
| `contextMenus`                                                        | Adds "Save quote to Foxing" to the right-click menu for selected text.                                                                                                          |
| Host: `foxing.app`                                                    | Downloads the list of books, and saves a book, a quote, or highlights to the reader's own Foxing account with the sign-in they already have there.                              |
| Optional hosts: `www.amazon.com`, `www.goodreads.com`, `bookshop.org` | Shows the tag on book pages there. Asked for only when the reader presses "Turn on book tags", and they can turn it off again.                                                  |

- **Single purpose:** Reading books and keeping track of them with Foxing: read your own ebooks, and send books, quotes, and highlights to your Foxing shelf and book club.
- **Remote code:** None.

## Privacy

- **Data to tick on the Privacy tab** (Chrome counts data kept only on the computer):
  - **Personally identifiable information:** none collected by the extension; the reader's Foxing account is used through their existing sign-in.
  - **Authentication information:** none. The extension does not read cookies and keeps no password or token. Its requests to foxing.app are sent by Chrome with the reader's own foxing.app sign-in, as a foxing.app page's are.
  - **Website content:** the title, author, and ISBN on a book page; the words the reader selects and saves as a quote; and the Kindle highlights and notes the reader brings in.
  - **Web history:** the title of the page a saved quote came from, and of no other page.
  - **User activity:** none. No analytics and no error reports.
- **Where it is kept:** ebook files, places, highlights, and notes made in the extension's reader stay on the computer. Removing a book deletes them; removing the extension deletes them all.
- **Who receives it:** Foxing, and only what the reader saves: a book, a quote, or highlights. A word looked up in the reader's dictionary is sent to Foxing.
- **Not sold, not used for anything but the reader's own shelf and notes, not used for credit decisions.**
- **Policy URL:** https://foxing.app/privacy#chrome

## For the reviewer

The Test instructions tab says how to try it: the ebook reader and the tags need no account, and saving takes a free Foxing account, made with any email and no password.

Before an upload, check by hand in Chrome what the tests cannot reach (`README.md`), including real pages on the three stores and Amazon's Kindle notebook.

## Firefox Add-ons

Not submitted. It goes up under the Foxing LLC Mozilla account at https://addons.mozilla.org/developers/.

- **File:** zip the contents of `extension/dist-firefox` after `npm run build:extension -w web -- --firefox`. It takes the same `version` rule.
- **Source code:** Mozilla asks for it, because the build is bundled. Upload `git archive --format=zip HEAD`, and paste the build steps: "Node (the version in .nvmrc) and npm on Linux or macOS. Run `npm ci --allow-git=all` (some of our own packages come from our public GitHub repositories), then `npm run build:extension -w web -- --firefox`. The result is in apps/web/extension/dist-firefox."
- **Name, summary, and description:** as above, with Firefox where they say Chrome.
- **Website, support, and privacy policy:** as above.
- **Data in the install prompt:** website content and browsing activity: the books, quotes, and highlights a reader saves to Foxing, and the title of the page a quote came from.
- **Notes for the reviewer:** "The ebook reader needs no account. Press the Foxing button, choose My books, then Add a book, and pick any EPUB without DRM. Book tags are off until you press Turn on book tags, and Firefox then asks for access to three bookstores. Saving books and quotes takes a free account at foxing.app, made with any email address and no password. Requests go to foxing.app only. The innerHTML warnings are React's and Readium's own code. The import warning is the app loading its own bundled files."
