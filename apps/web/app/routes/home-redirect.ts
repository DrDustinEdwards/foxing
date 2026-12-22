import { redirect } from "react-router";

/** The first screen was /home; old links and bookmarks land on Today. */
export function loader() {
  return redirect("/today", 301);
}
