import { llmsResponse } from "@drdustinedwards/site-helpers/llms";
import { SITE_ORIGIN } from "~/lib/origins";
import type { Route } from "./+types/llms";

const HUBS = [
  {
    path: "/books",
    title: "Books",
    description: "The catalog of public-domain classics, readable free.",
  },
  {
    path: "/awards",
    title: "Awards",
    description: "Nobel, Pulitzer, Newbery and other award-winning classics.",
  },
  {
    path: "/picks",
    title: "Picks",
    description: "Every pick from Oprah, Reese, Jenna, Belletrist and other clubs.",
  },
  {
    path: "/book-of-the-month",
    title: "Book of the month",
    description: "Foxing's own monthly pick.",
  },
  {
    path: "/journal",
    title: "Journal",
    description: "Essays and close readings of the great books.",
  },
  {
    path: "/guide",
    title: "Guide",
    description: "How to find books, track reading, join clubs and follow readers.",
  },
  { path: "/features", title: "Features", description: "What a reader can do on Foxing today." },
  {
    path: "/compare",
    title: "Compare",
    description: "Foxing and other reading apps, side by side.",
  },
  { path: "/about", title: "About", description: "What Foxing is and who makes it." },
];

export function loader({ request }: Route.LoaderArgs) {
  return llmsResponse({
    origin: SITE_ORIGIN,
    request,
    title: "Foxing",
    summary:
      "Foxing is a reading home for the classics: read public-domain books free, track what you finish, and follow the conversations around great books.",
    intro: ["Citation is welcome. Please cite Foxing and link the page's URL."],
    sections: [
      { heading: "Site", links: HUBS.map((hub) => ({ ...hub, url: `${SITE_ORIGIN}${hub.path}` })) },
    ],
  });
}
