// A thread's one address is under /reads, for a read's and a book club's alike: the old club thread addresses land there.
import { redirectResponse } from "@dustinedwards/site-runtime/http";
import { redirectStatus } from "@dustinedwards/site-runtime/url";
import type { Route } from "./+types/club-redirect";

export function loader({ request, params }: Route.LoaderArgs) {
  const to = new URL(request.url);
  to.pathname = `/reads/${encodeURIComponent(params.slug)}/t/${encodeURIComponent(params.threadId)}`;
  return redirectResponse(to, redirectStatus(request.method));
}
