import { linkOpen } from "@foxing/client/not-open";

export const PAGE_DATES_KEY = "sitemap:page-dates";

/** The public pages with one fixed address: each has a Markdown copy and a day it last changed, for the sitemap. A page not open yet is none of that. */
export const TRACKED_PAGES = [
  "/",
  "/books",
  "/awards",
  "/picks",
  "/book-of-the-month",
  "/writers",
  "/clubs",
  "/journal",
  "/journal/archive",
  "/about",
  "/accessibility",
  "/features",
  "/compare",
  "/pricing",
  "/guide",
  "/own-books",
  "/app-guide",
  "/extension",
  "/foxing-reader",
  "/connector",
  "/integrations",
  "/privacy",
  "/terms",
  "/support",
  "/delete-account",
].filter(linkOpen);
