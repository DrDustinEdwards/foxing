// A club that became a read: its old addresses land on the read's. The bare list is a temporary redirect, because
// /clubs is about to list book clubs again and a browser keeps a permanent one.
import { redirect } from "react-router";
import type { Route } from "./+types/club-redirect";

export function loader({ params }: Route.LoaderArgs) {
  if (!params.slug) return redirect("/reads", 302);
  return redirect(`/reads/${params.slug}${params.threadId ? `/t/${params.threadId}` : ""}`, 301);
}
