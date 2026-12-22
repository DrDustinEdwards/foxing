// A club is a read now: the old club addresses land on the read's.
import { redirect } from "react-router";
import type { Route } from "./+types/club-redirect";

export function loader({ params }: Route.LoaderArgs) {
  const read = params.slug ? `/${params.slug}` : "";
  return redirect(`/reads${read}${params.threadId ? `/t/${params.threadId}` : ""}`, 301);
}
