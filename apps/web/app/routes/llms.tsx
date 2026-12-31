import { llmsResponse } from "@drdustinedwards/site-helpers/llms";
import { SITE_ORIGIN } from "~/lib/origins";
import type { Route } from "./+types/llms";

const HUBS = [
  {
    path: "/books",
    title: "Books",
    description: "The catalog of public-domain classics, readable in the browser.",
  },
  {
    path: "/awards",
    title: "Awards",
    description: "Nobel, Pulitzer, Newbery, and other award-winning classics.",
  },
  {
    path: "/picks",
    title: "Picks",
    description: "Picks from Oprah, Reese, Jenna, Belletrist, and other clubs.",
  },
  {
    path: "/journal",
    title: "Journal",
    description: "Essays and close readings of the great books.",
  },
  {
    path: "/guide",
    title: "Guide",
    description: "How to find books, track reading, join clubs, and follow readers.",
  },
  {
    path: "/own-books",
    title: "Where can I get books?",
    description: "Shops with ebooks you can read in Foxing, and how to add your own.",
  },
  {
    path: "/extension",
    title: "Foxing for Chrome",
    description:
      "A free extension that reads your own ebooks and saves books and quotes to Foxing.",
  },
  {
    path: "/foxing-reader",
    title: "Foxing Reader for Grok",
    description:
      "A free Grok bot that helps you finish any book a little each day without spoilers.",
  },
  {
    path: "/connector",
    title: "Foxing for Claude, ChatGPT, and Grok",
    description:
      "Foxing as a connector (MCP server) at https://foxing.app/mcp: a reader's place, shelves, and notes in the AI app they use.",
  },
  {
    path: "/integrations",
    title: "Integrations",
    description:
      "Every place Foxing works outside its own pages: Chrome, AI apps, and the Grok bot.",
  },
  { path: "/features", title: "Features", description: "What a reader can do on Foxing today." },
  {
    path: "/compare",
    title: "Compare",
    description: "Foxing and other reading apps, side by side.",
  },
  { path: "/pricing", title: "Pricing", description: "What Foxing costs, on one page." },
  { path: "/about", title: "About", description: "What Foxing is and who makes it." },
];

export function loader({ request }: Route.LoaderArgs) {
  return llmsResponse({
    origin: SITE_ORIGIN,
    request,
    title: "Foxing",
    summary:
      "Foxing is a reading home for the classics: read public-domain books, track what you finish, and follow the conversations around great books.",
    intro: ["Citation is welcome. Please cite Foxing and link the page's URL."],
    sections: [
      { heading: "Site", links: HUBS.map((hub) => ({ ...hub, url: `${SITE_ORIGIN}${hub.path}` })) },
    ],
  });
}
