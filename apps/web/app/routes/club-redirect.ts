// A thread's one address is under /reads, for a read's and a book club's alike: the old club thread addresses land there.
import { redirect } from "react-router";
import type { Route } from "./+types/club-redirect";

export function loader({ params }: Route.LoaderArgs) {
  return redirect(`/reads/${params.slug}/t/${params.threadId}`, 301);
}
